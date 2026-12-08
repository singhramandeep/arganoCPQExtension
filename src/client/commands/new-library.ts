// "BML: New Library" - creates the folder, empty script and metadata template in the right place.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { ENV_MARKER } from "../../shared/environments.ts";
import { libraryFiles, validateVariableName } from "../../shared/new-library.ts";
import type { ScriptKind } from "../../shared/pathing.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, writeTextFile } from "../files.ts";

/** Environment folders: those with a marker, or `<workspace>/<customer>/<environment>` folders of known customers. */
function environmentFolders(service: EnvironmentService): { label: string; description: string; path: string }[] {
  const found: { label: string; description: string; path: string }[] = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const customer of service.customers()) {
      for (const env of customer.environments) {
        const path = join(folder.uri.fsPath, customer.name, env.name);
        if (existsSync(path) || existsSync(join(path, ENV_MARKER))) found.push({ label: `${customer.name} / ${env.name}`, description: env.type === "prod" ? "PROD" : "", path });
      }
    }
  }
  return found;
}

async function pickEnvironmentRoot(service: EnvironmentService): Promise<string | undefined> {
  const folders = environmentFolders(service);
  if (folders.length === 0) {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (workspace === undefined) void vscode.window.showErrorMessage("Open a folder first.");
    else void vscode.window.showWarningMessage("No customer environment folders found. Add customers with 'BML: Manage Customer Environments' and create their workspace folders; using the workspace folder for now.");
    return workspace;
  }
  return (await vscode.window.showQuickPick(folders, { title: "Environment for the new library" }))?.path;
}

function existingProcesses(root: string): string[] {
  const dir = join(root, "commerceAndDocuments", "processDefinition");
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
}

async function pickProcess(root: string): Promise<string | undefined> {
  const processes = existingProcesses(root);
  if (processes.length > 0) return vscode.window.showQuickPick(processes, { title: "Commerce process" });
  return vscode.window.showInputBox({ title: "Commerce process folder name", value: "oraclecpqo", validateInput: (v) => (v.trim() === "" ? "Required." : null) });
}

async function askKind(): Promise<ScriptKind | undefined> {
  const pick = await vscode.window.showQuickPick(
    [
      { label: "Util library", description: "util.<name>(...)  developerTools/bmlLibrary", scriptKind: "util" as const },
      { label: "Commerce library", description: "commerce.<name>(...)  processDefinition/<process>/transaction/libraries", scriptKind: "commerce" as const },
    ],
    { title: "Kind of library" },
  );
  return pick?.scriptKind;
}

export async function newLibrary(service: EnvironmentService, output: vscode.OutputChannel): Promise<void> {
  const kind = await askKind();
  if (kind === undefined) return;
  const root = await pickEnvironmentRoot(service);
  if (root === undefined) return;
  const process = kind === "commerce" ? await pickProcess(root) : undefined;
  if (kind === "commerce" && process === undefined) return;
  const varName = await vscode.window.showInputBox({ title: "Variable name (used as util.<name> / commerce.<name>)", validateInput: (v) => validateVariableName(v) });
  if (varName === undefined) return;
  const displayName = (await vscode.window.showInputBox({ title: "Display name", value: varName })) ?? varName;
  const files = libraryFiles({ kind, root, varName, displayName, process });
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
