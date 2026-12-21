// "BML: Analyze Code" - scans downloaded BML scripts against attributes.json and writes common-variables.md.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { analyzeEnvironmentVariables, renderCommonVariablesMarkdown } from "../../shared/analyze-code.ts";
import type { ScriptInput } from "../../shared/analyze-code.ts";
import type { ProcessAttributesFile } from "../../shared/attributes.ts";
import { commerceProcessesOf, environmentFolderName } from "../../shared/environments.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { generateLibraryDirectory } from "../library-directory.ts";
import { resolveSelectedEnvironment } from "./download.ts";
import { isBmlPath, isMetaPath } from "../../shared/file-kinds.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);

function collectScripts(dir: string, byStem: Map<string, ScriptInput>): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectScripts(full, byStem);
      continue;
    }
    if (isBmlPath(entry.name)) {
      const key = full.slice(0, -".bml".length);
      const item = byStem.get(key) ?? {};
      item.bml = readFileSync(full, "utf8");
      byStem.set(key, item);
    } else if (isMetaPath(entry.name)) {
      const key = full.slice(0, -"-meta.json".length);
      const item = byStem.get(key) ?? {};
      item.meta = readFileSync(full, "utf8");
      byStem.set(key, item);
    }
  }
}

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

  try {
    const byStem = new Map<string, ScriptInput>();
    collectScripts(envRoot, byStem);
    const scripts = [...byStem.values()];
    const processes = commerceProcessesOf(selected.environment);
    const summaries: string[] = [];

    for (const proc of processes) {
      const metaDir = join(envRoot, "metadata", environmentFolderName(proc.processVarName));
      const attrsPath = join(metaDir, "attributes.json");
      if (!existsSync(attrsPath)) {
        log(output, `Skipping ${proc.processVarName}: ${attrsPath} not found. Run 'BML: Fetch Commerce Attributes' first.`);
        continue;
      }
      const processAttrs = JSON.parse(readFileSync(attrsPath, "utf8")) as ProcessAttributesFile;
      const mdPath = join(metaDir, "common-variables.md");
      const existing = existsSync(mdPath) ? readFileSync(mdPath, "utf8") : null;
      const result = analyzeEnvironmentVariables(scripts, processAttrs, existing);
      await writeTextFile(mdPath, renderCommonVariablesMarkdown(result));
      summaries.push(`${proc.processVarName} (${result.header.length} header, ${result.line.length} line)`);
    }

    const libCount = await generateLibraryDirectory(envRoot, label, output);
    const usageReport = await scanAndSaveDataTableUsage(envRoot, output, false);
    const tableCount = Object.keys(usageReport.tables).length;
    if (summaries.length === 0 && libCount === 0 && tableCount === 0) {
      void vscode.window.showWarningMessage(`No attributes.json found for ${label}. Run 'BML: Fetch Commerce Attributes' first.`);
      return false;
    }
    const parts: string[] = [];
    if (summaries.length > 0) parts.push(summaries.join(", "));
    if (libCount > 0) parts.push(`${libCount} libraries indexed`);
    if (tableCount > 0) parts.push(`${tableCount} data tables mapped`);
    const detail = parts.length > 0 ? `: ${parts.join(", ")}` : "";
    log(output, `Analyzed ${scripts.length} scripts in ${label}${detail}`);
    void vscode.window.showInformationMessage(`Analyzed ${scripts.length} scripts in ${label}${detail}.`);
    return true;
  } catch (error) {
    log(output, `Analyze code for ${label} failed`, error);
    void vscode.window.showErrorMessage(`Analyze code failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
