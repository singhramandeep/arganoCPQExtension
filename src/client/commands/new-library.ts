// "BML: New Library" - creates the folder, empty script and metadata template in the right place.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { commerceProcessesOf, defaultCommerceProcess, ENV_MARKER, environmentFolderName } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { libraryFiles, normalizeLibraryVarName, validateVariableName } from "../../shared/new-library.ts";
import type { NewLibraryPreset } from "../../shared/new-library.ts";
import type { ScriptKind } from "../../shared/pathing.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, writeTextFile } from "../files.ts";

interface EnvChoice {
  label: string;
  description: string;
  path: string;
  env?: Environment;
}

/** Environment folders: those with a marker, or `<workspace>/<customer>/<environment>` folders of known customers. */
function environmentFolders(service: EnvironmentService): EnvChoice[] {
  const found: EnvChoice[] = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const customer of service.customers()) {
      for (const env of customer.environments) {
        const path = join(folder.uri.fsPath, environmentFolderName(customer.name), environmentFolderName(env.name));
        if (existsSync(path) || existsSync(join(path, ENV_MARKER))) {
          found.push({ label: `${customer.name} / ${env.name}`, description: env.type === "prod" ? "PROD" : "", path, env });
        }
      }
    }
  }
  return found;
}

async function pickEnvironment(service: EnvironmentService): Promise<{ root: string; env?: Environment } | undefined> {
  const folders = environmentFolders(service);
  if (folders.length === 0) {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (workspace === undefined) {
      void vscode.window.showErrorMessage("Open a folder first.");
      return undefined;
    }
    void vscode.window.showWarningMessage("No customer environment folders found. Add customers with 'BML: Manage Customer Environments' and create their workspace folders; using the workspace folder for now.");
    return { root: workspace };
  }
  if (folders.length === 1) return { root: folders[0].path, env: folders[0].env };
  const picked = await vscode.window.showQuickPick(folders, { title: "Environment for the new library" });
  return picked === undefined ? undefined : { root: picked.path, env: picked.env };
}

function existingProcesses(root: string): string[] {
  const dir = join(root, "commerceAndDocuments", "processDefinition");
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
}

async function pickProcess(root: string, env?: Environment): Promise<string | undefined> {
  const configured = env !== undefined ? commerceProcessesOf(env) : [];
  const defaultProc = env !== undefined ? defaultCommerceProcess(env).processVarName : undefined;
  const fromDisk = existingProcesses(root);
  const byVar = new Map<string, { label: string; description: string; proc: string }>();
  for (const p of configured) {
    const isDef = p.processVarName === defaultProc;
    const tag = p.label ? `${p.label} (${p.processVarName})` : p.processVarName;
    byVar.set(p.processVarName, { label: tag, description: isDef ? "Default" : "", proc: p.processVarName });
  }
  for (const name of fromDisk) {
    if (!byVar.has(name)) byVar.set(name, { label: name, description: "", proc: name });
  }
  const items = [...byVar.values()].sort((a, b) => (a.proc === defaultProc ? -1 : b.proc === defaultProc ? 1 : a.label.localeCompare(b.label)));
  if (items.length === 1) return items[0].proc;
  if (items.length > 1) return (await vscode.window.showQuickPick(items, { title: "Commerce process (transaction level)" }))?.proc;
  return vscode.window.showInputBox({ title: "Commerce process folder name", value: defaultProc ?? "oraclecpqo", validateInput: (v) => (v.trim() === "" ? "Required." : null) });
}

async function askKind(): Promise<ScriptKind | undefined> {
  const pick = await vscode.window.showQuickPick(
    [
      { label: "Util library", description: "util.<name>(...)  developerTools/bmlLibrary", scriptKind: "util" as const },
      { label: "Commerce library", description: "commerce.<name>_c(...)  processDefinition/<process>/transaction/libraries", scriptKind: "commerce" as const },
    ],
    { title: "Kind of library" },
  );
  return pick?.scriptKind;
}

interface LibraryTarget {
  kind: ScriptKind;
  root: string;
  env?: Environment;
}

/** From a Libraries group the kind and environment are known; otherwise the user picks them. */
async function chooseTarget(service: EnvironmentService, preset: NewLibraryPreset | undefined): Promise<LibraryTarget | undefined> {
  if (preset !== undefined) {
    return { kind: preset.kind, root: preset.root, env: service.findEnvironment(preset.customerName, preset.environmentName)?.environment };
  }
  const kind = await askKind();
  if (kind === undefined) return undefined;
  const chosen = await pickEnvironment(service);
  return chosen === undefined ? undefined : { kind, ...chosen };
}

export async function newLibrary(service: EnvironmentService, output: vscode.OutputChannel, preset?: NewLibraryPreset): Promise<void> {
  const target = await chooseTarget(service, preset);
  if (target === undefined) return;
  const { kind } = target;
  const process = kind === "commerce" ? await pickProcess(target.root, target.env) : undefined;
  if (kind === "commerce" && process === undefined) return;
  const rawVarName = await vscode.window.showInputBox({
    title: kind === "commerce" ? "Variable name (_c will be appended automatically if missing)" : "Variable name (used as util.<name>)",
    validateInput: (v) => validateVariableName(v),
  });
  if (rawVarName === undefined) return;
  const varName = normalizeLibraryVarName(kind, rawVarName);
  const displayName = await vscode.window.showInputBox({
    title: "Library name (display name)",
    value: varName,
    validateInput: (v) => (v.trim() === "" ? "A library name is required." : null),
  });
  if (displayName === undefined) return;
  const description = await vscode.window.showInputBox({
    title: "Description",
    prompt: "Describe what this library does (saved in -meta.json and the script header)",
    validateInput: (v) => (v.trim() === "" ? "A description is required." : null),
  });
  if (description === undefined) return;
  const authorName = vscode.workspace.getConfiguration("argano.bml").get<string>("authorName", "").trim();
  const createdDate = new Date().toISOString().slice(0, 10);
  const files = libraryFiles({ kind, root: target.root, varName, displayName: displayName.trim(), description: description.trim(), authorName, createdDate, process });
  try {
    if (await fileExists(vscode.Uri.file(files.codePath))) {
      void vscode.window.showErrorMessage(`${varName} already exists in this environment.`);
      return;
    }
    await writeTextFile(files.metaPath, files.metaText);
    await writeTextFile(files.codePath, files.codeText);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(files.codePath)));
  } catch (error) {
    log(output, `Could not create library ${varName}`, error);
    void vscode.window.showErrorMessage(`Could not create the library: ${error instanceof Error ? error.message : String(error)}`);
  }
}
