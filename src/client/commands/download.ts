// "BML: Download Environment Code" - fetches adminMeta zip via CPQ REST API and puts it into the workspace, without replacing changes of the user (ADR 0014).

import { join } from "node:path";
import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { ENV_MARKER, markerFor } from "../../shared/environments.ts";
import { extractZip } from "../../shared/zip.ts";
import { showWarningMessage } from "../dialogs.ts";
import { runFetch } from "../environment-fetch.ts";
import { chooseEnvironment } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { downloadAdminMeta } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { applyDownload } from "../apply-download.ts";
import type { ApplyDeps, DownloadSummary } from "../apply-download.ts";
import { log, writeTextFile } from "../files.ts";
import type { StepOptions } from "../step-lock.ts";
import { selectedProcessesOf, splitDownload } from "../../shared/selected-processes.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { offerToDeleteUnselected } from "../process-cleanup.ts";
import { generateLibraryDirectory } from "../library-directory.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { askAboutConflicts } from "./conflicts.ts";

/** Puts a download in the environment's folder. `except`: a script that the caller handles. */
export async function writeExtractedFiles(
  root: string,
  download: ReturnType<typeof extractZip>,
  selected: SelectedEnvironment,
  apply: ApplyDeps,
  since: number,
  output: vscode.OutputChannel,
  except?: string,
): Promise<{ count: number; scripts: number; skipped: string[]; missing: string[]; summary: DownloadSummary }> {
  // CPQ always sends every process; the ones that are not selected are never written.
  const { kept: entries, skipped, missing } = splitDownload(download, selected.environment);
  await writeTextFile(join(root, ENV_MARKER), `${JSON.stringify(markerFor(selected.customer, selected.environment), null, 2)}\n`);
  const summary = await applyDownload(root, entries, { ...apply, envName: selected.environment.name, missing, output, since, except });
  return { count: entries.length, scripts: entries.filter((e) => isBmlPath(e.path)).length, skipped, missing, summary };
}

/** What the download did with scripts that were here before. */
function summaryText({ updated, kept, outdated, failed }: DownloadSummary): string {
  return [
    updated > 0 ? `Updated ${updated}.` : "",
    kept > 0 ? `Kept your changes in ${kept}.` : "",
    outdated > 0 ? `Left ${counted(outdated, "script")} as ${outdated === 1 ? "it is" : "they are"}, because of a change during the download.` : "",
    failed.length > 0 ? `Could not write ${counted(failed.length, "script")}, see Output > Oracle CPQ BML Workbench.` : "",
  ].filter((part) => part !== "").join(" ");
}

export async function downloadEnvironmentCode(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  apply: ApplyDeps,
  preselected?: unknown,
  options?: StepOptions,
): Promise<boolean> {
  const selected = await chooseEnvironment(service, output, preselected, "Open a workspace folder first; environment code is downloaded inside it.");
  if (selected === null) return false;
  const { label, root } = selected;

  let isSaved = false;
  const isFetched = await runFetch({ step: "downloadEnvironment", service, output, selected, options }, async ({ environment, password, ask, save }) => {
    const since = apply.versions.mark();
    // Unpacked before anything is saved: an answer that is not a complete zip changes no files.
    const entries = await ask(`Downloading BML from ${label}...`, async ({ signal }) => extractZip(await downloadAdminMeta(environment, password, signal)));
    const { count, scripts, skipped, missing, summary } = await save(`Saving the code of ${label}...`, () => writeExtractedFiles(root, entries, selected, apply, since, output));
    isSaved = true;
    if (skipped.length > 0) log(output, `Not saved, because these commerce processes are not selected: ${skipped.join(", ")}`);
    const selectedProcesses = selectedProcessesOf(environment);
    await offerToDeleteUnselected(root, label, selectedProcesses, output, options === undefined ? undefined : (options.agreedFolders ?? []));
    await generateLibraryDirectory(root, label, output, selectedProcesses);
    // An earlier usage file can still name scripts of a process that is no longer selected.
    if (loadDataTableUsage(root, output, selectedProcesses) !== null) {
      await save(`Counting the queries on data tables of ${label}...`, () => scanAndSaveDataTableUsage(root, output, false, selectedProcesses));
    }
    if (missing.length > 0) void showWarningMessage(`The download from ${label} has no code for ${missing.map((process) => service.processTitle(selected.customer, environment.name, process)).join(", ")}. Check the name in Manage Customer Environments, or the process may have no BML yet.`);
    // The other scripts are saved, but the environment is not complete.
    if (summary.failed.length > 0) throw new Error(summaryText(summary));
    const leftOut = skipped.length === 0 ? "" : `Left out ${skipped.length} commerce process${skipped.length === 1 ? "" : "es"} that ${skipped.length === 1 ? "is" : "are"} not selected.`;
    return [`Downloaded ${counted(scripts, "BML script")} (${counted(count, "file")}) from ${label} into ${root}.`, summaryText(summary), leftOut].filter((part) => part !== "").join(" ");
  });
  if (isSaved) askAboutConflicts(selected, root, apply.versions);
  if (!isFetched) return false;
  const waiting = apply.versions.conflicts(root).length;
  if (waiting > 0) options?.onNote?.(`${counted(waiting, "script")} ${waiting === 1 ? "needs" : "need"} your decision: right-click the environment and choose Resolve Conflicts with CPQ.`);
  return true;
}
