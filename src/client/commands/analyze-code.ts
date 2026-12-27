// "BML: Analyze Code" - scans downloaded BML scripts against the fetched attributes and saves how many use each one.

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { withTook } from "../../shared/elapsed.ts";
import { countAttributeUses } from "../../shared/analyze-code.ts";
import { countUses } from "../../shared/attribute-notes.ts";
import type { AttributeLevel } from "../../shared/attribute-notes.ts";
import { commerceProcessesOf, environmentFolderName } from "../../shared/environments.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { updateAttributeNotes } from "../attribute-notes-store.ts";
import { countConfigAttributeUses } from "../config-attributes.ts";
import { log } from "../files.ts";
import { serverScriptsOf } from "../open-workspace.ts";
import { scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { generateLibraryDirectory } from "../library-directory.ts";
import { resolveSelectedEnvironment } from "./download.ts";
import { collectScripts } from "../script-files.ts";
import { isSameProcess, selectedProcessesOf } from "../../shared/selected-processes.ts";
import { countSystemAttributeUses, requireSystemAttributes } from "./fetch-system-attributes.ts";

export async function analyzeCodeCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;

  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  if (!existsSync(envRoot)) {
    void vscode.window.showWarningMessage(`Folder ${envRoot} does not exist. Run 'BML: Download Environment Code' first.`);
    return false;
  }

  const startedAt = Date.now();
  try {
    if ((await requireSystemAttributes(envRoot, label, selected)) === null) return false;
    const selectedProcesses = selectedProcessesOf(selected.environment);
    const scripts = collectScripts(envRoot, selectedProcesses);
    await countSystemAttributeUses(envRoot, scripts, selectedProcesses);
    const processes = commerceProcessesOf(selected.environment);
    const summaries: string[] = [];

    for (const proc of processes) {
      const process = proc.processVarName;
      // Only this process's own scripts: attributes of the same name in another process are different attributes.
      const processScripts = scripts.filter((s) => s.process !== undefined && isSameProcess(s.process, process));
      const saved = await updateAttributeNotes({ envRoot, process, selected: selectedProcesses }, ({ lists, notes }) =>
        lists.reduce((counted, list) => countUses(counted, list.level, countAttributeUses(processScripts, list)), notes),
      );
      if (saved === null) {
        log(output, `Skipping ${process}: no readable attributes.json. Run 'BML: Fetch Commerce Attributes' first.`);
        continue;
      }
      const used = (level: AttributeLevel): number => saved.notes[level]?.uses?.size ?? 0;
      summaries.push(`${service.processTitle(selected.customer, selected.environment.name, process)}: ${used("header")} header, ${used("line")} line`);
    }

    const configScripts = await countConfigAttributeUses(envRoot, serverScriptsOf(envRoot, selectedProcesses));
    const libCount = await generateLibraryDirectory(envRoot, label, output, selectedProcesses);
    const usageReport = await scanAndSaveDataTableUsage(envRoot, output, false, selectedProcesses);
    const tableCount = Object.keys(usageReport.tables).length;
    if (summaries.length === 0 && libCount === 0 && tableCount === 0 && configScripts === 0) {
      void vscode.window.showWarningMessage(`No attributes.json found for ${label}. Run 'BML: Fetch Commerce Attributes' first.`);
      return false;
    }
    const parts: string[] = [];
    if (summaries.length > 0) parts.push(summaries.join(", "));
    if (libCount > 0) parts.push(`${libCount} libraries indexed`);
    if (tableCount > 0) parts.push(`${tableCount} data tables mapped`);
    if (configScripts > 0) parts.push(`configuration attributes counted in ${configScripts} rules`);
    const detail = parts.length > 0 ? `: ${parts.join(", ")}` : "";
    log(output, `Analyzed ${scripts.length} scripts in ${label}${detail}`);
    void vscode.window.showInformationMessage(withTook(`Analyzed ${scripts.length} scripts in ${label}${detail}.`, startedAt));
    return true;
  } catch (error) {
    log(output, `Analyze code for ${label} failed`, error);
    void vscode.window.showErrorMessage(`Analyze code failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
