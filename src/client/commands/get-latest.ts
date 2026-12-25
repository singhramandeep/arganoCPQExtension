// "BML: Get Latest from CPQ" - replaces one Util library with the version CPQ has, after asking when local changes would be lost.

import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { libraryInDownload, latestDecision, differentPart } from "../../shared/latest-library.ts";
import type { DownloadedLibrary } from "../../shared/latest-library.ts";
import { directoryKey } from "../../shared/library-directory.ts";
import { normalizePath, scriptTargetOf } from "../../shared/pathing.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import { cpqRelativePath } from "../../shared/validate.ts";
import { extractZip } from "../../shared/zip.ts";
import type { ZipFileEntry } from "../../shared/zip.ts";
import { downloadAdminMeta } from "../cpq-api.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile, replaceTextFile } from "../files.ts";
import { DIRECTORY_FILE, generateLibraryDirectory } from "../library-directory.ts";
import { metadataSynced } from "../metadata-sync.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";
import { whilePublishing } from "./validate.ts";

const VERSION_SCHEME = "argano-bml-cpq-version";

export interface GetLatestDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  tracker: ValidationTracker;
}

interface Library {
  name: string;
  codePath: string;
  /** The environment's folder. */
  root: string;
  label: string;
  selected: SelectedEnvironment;
}

/** The left side of the comparison: read-only text that is never written to the workspace. */
class CpqVersions implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private count = 0;

  add(fileName: string, text: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: VERSION_SCHEME, path: `/${++this.count}/${fileName}` });
    this.texts.set(uri.toString(), text);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? "";
  }
}

const versions = new CpqVersions();
/** Libraries that are being fetched, so a second click does not start another download. */
const running = new Set<string>();

function libraryOf(service: EnvironmentService, source: vscode.Uri | { path?: string } | undefined): Library | null {
  const path = source === undefined ? vscode.window.activeTextEditor?.document.uri.fsPath : "fsPath" in source ? source.fsPath : source.path;
  const target = path === undefined ? null : scriptTargetOf(path);
  if (target === null || target.kind !== "util") return null;
  const detected = service.detect(target.codePath);
  const root = service.folderOf(target.codePath);
  if (detected === null || root === null) return null;
  const selected = { customer: detected.customer.name, environment: detected.environment };
  return { name: target.varName, codePath: vscode.Uri.file(target.codePath).fsPath, root, label: `${selected.customer} / ${selected.environment.name}`, selected };
}

async function askToReplace(library: Library, local: { bml: string; meta: string | null }, cpq: DownloadedLibrary<ZipFileEntry>): Promise<boolean> {
  const { name, codePath, label } = library;
  const choice = await vscode.window.showWarningMessage(
    `${name} has changes on this computer that are not saved to CPQ.`,
    { modal: true, detail: `Replace puts the version from ${label} in their place.` },
    "Show Differences",
    "Replace",
  );
  if (choice !== "Show Differences") return choice === "Replace";
  const isMeta = differentPart(local, cpq) === "meta";
  const localPath = isMeta ? metaPathOf(codePath) : codePath;
  const left = versions.add(basename(localPath), isMeta ? (cpq.meta ?? "") : cpq.bml);
  await vscode.commands.executeCommand("vscode.diff", left, vscode.Uri.file(localPath), `${basename(localPath)}: ${label} ↔ this computer`);
  return (await vscode.window.showInformationMessage(`Replace ${name} with the version from ${label}?`, "Replace", "Keep Mine")) === "Replace";
}

/** Writes the files as a download does. Unsaved typing is replaced first, so that no editor keeps text that is no longer on disk. */
async function writeLibrary({ root, codePath }: Library, cpq: DownloadedLibrary<ZipFileEntry>): Promise<void> {
  const files = cpq.files.map((file) => ({ uri: vscode.Uri.file(join(root, ...file.path.split("/"))), data: file.data }));
  await whilePublishing(codePath, async () => {
    for (const { uri, data } of files) {
      const key = normalizePath(uri.fsPath).toLowerCase();
      const unsaved = vscode.workspace.textDocuments.find((doc) => doc.isDirty && normalizePath(doc.uri.fsPath).toLowerCase() === key);
      if (unsaved === undefined) continue;
      await replaceTextFile(uri.fsPath, new TextDecoder().decode(data));
      if (unsaved.isDirty) throw new Error(`Could not save ${uri.fsPath}. Save or close it, then try again.`);
    }
    // Saving can start a metadata update; it must not run after the Meta file of CPQ is written.
    await metadataSynced(codePath);
    for (const { uri, data } of files) await vscode.workspace.fs.writeFile(uri, data);
  });
}

/** The files that a download makes from the scripts. A problem here leaves the library as it is now: replaced. */
async function updateDerivedFiles({ name, root, label }: Library, selected: SelectedProcesses, output: vscode.OutputChannel): Promise<void> {
  try {
    if (existsSync(join(root, "metadata", DIRECTORY_FILE))) await generateLibraryDirectory(root, label, output, selected, directoryKey("util", name));
    if (loadDataTableUsage(root, output, selected) !== null) await scanAndSaveDataTableUsage(root, output, false, selected);
  } catch (error) {
    log(output, `Updating the library directory or the data table usage after getting ${name} failed`, error);
    void vscode.window.showWarningMessage(`${name} is replaced, but the library directory or the data table usage could not be updated. Run BML: Analyze Code.`);
  }
}

async function getLatest(library: Library, { service, output, tracker }: GetLatestDeps): Promise<void> {
  const { name, codePath, label, selected } = library;
  const password = await resolvePassword(service, selected);
  if (password === null) return;
  const zip = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Getting ${name} from ${label}...`, cancellable: true },
    (_progress, token) => {
      const controller = new AbortController();
      token.onCancellationRequested(() => controller.abort());
      return downloadAdminMeta(selected.environment, password, controller.signal);
    },
  );
  const cpq = libraryInDownload(extractZip(zip), cpqRelativePath(codePath) ?? "");
  if (cpq === null) {
    await tracker.recordDownloadedScript(codePath, null, selected.environment.name);
    void vscode.window.showWarningMessage(`${label} no longer has ${name}. The files on this computer are not changed.`);
    return;
  }
  await metadataSynced(codePath);
  const local = { bml: (await readTextFile(codePath)) ?? "", meta: await readTextFile(metaPathOf(codePath)) };
  const decision = latestDecision(local, cpq, await tracker.hasLocalChanges(codePath));
  if (decision === "ask" && !(await askToReplace(library, local, cpq))) return;
  if (decision !== "latest") await writeLibrary(library, cpq);
  await tracker.recordDownloadedScript(codePath, cpq, selected.environment.name);
  if (decision === "latest") {
    void vscode.window.showInformationMessage(`${name} is already the version of ${label}.`);
    return;
  }
  log(output, `Replaced ${name} with the version from ${label}`);
  await updateDerivedFiles(library, selectedProcessesOf(selected.environment), output);
  void vscode.window.showInformationMessage(`${name} is now the version of ${label}.`);
}

/** `source` is a row of the Argano CPQ Explorer or a file; without one the active editor counts. */
export async function getLatestCommand(deps: GetLatestDeps, source?: vscode.Uri | { path?: string }): Promise<void> {
  const library = libraryOf(deps.service, source);
  if (library === null) {
    void vscode.window.showInformationMessage("Get Latest from CPQ works for a Util library of an environment in BML: Manage Customer Environments.");
    return;
  }
  const key = normalizePath(library.codePath).toLowerCase();
  if (running.has(key)) return;
  running.add(key);
  try {
    await getLatest(library, deps);
  } catch (error) {
    log(deps.output, `Getting ${library.name} from ${library.label} failed`, error);
    void vscode.window.showErrorMessage(`Get Latest from CPQ failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    running.delete(key);
  }
}

export function registerGetLatest(context: vscode.ExtensionContext, deps: GetLatestDeps): void {
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(VERSION_SCHEME, versions),
    vscode.commands.registerCommand(COMMANDS.getLatest, (source?: vscode.Uri | { path?: string }) => getLatestCommand(deps, source)),
  );
}
