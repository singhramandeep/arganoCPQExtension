// Commands that create or change a script's `-meta.json`: generate, quick fixes, form, and on-save sync.

import * as vscode from "vscode";
import { addAttributeToMetaText, addLibraryToMetaText, addParameterToMetaText, regenerateMetaText } from "../../shared/meta-actions.ts";
import type { AttributeList } from "../../shared/meta-actions.ts";
import type { CommandId } from "../../shared/permissions.ts";
import { parseMeta } from "../../shared/meta.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { readCopy, syncConfigMeta } from "../open-workspace.ts";
import { isWorkspaceLibraryCodePath, scriptTargetOf } from "../../shared/pathing.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../../shared/selected-processes.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile, replaceTextFile, writeTextFile } from "../files.ts";
import { loadKnownCommerceAttributes } from "../meta-context.ts";
import { loadMetaSync, syncEnabled, trackMetadataSync } from "../metadata-sync.ts";
import { registerCommand } from "../register-command.ts";
import { openExplorerScript, showScriptPanel } from "../script-panel.ts";
import { detailsTargetOf } from "../script-details.ts";
import { configTargetOf, editableTargetOf } from "../workspace-target.ts";
import { isBmlPath, isMetaPath } from "../../shared/file-kinds.ts";

type Transform = (text: string) => string | null;

function activeScriptPath(): string | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (document === undefined) return undefined;
  const path = document.uri.fsPath;
  return isMetaPath(path) ? path.replace(/-meta\.json$/i, ".bml") : path;
}

function isEditableWorkspaceScript(codePath: string): boolean {
  const inWorkspace = typeof codePath === "string" && vscode.workspace.getWorkspaceFolder(vscode.Uri.file(codePath)) !== undefined;
  return isWorkspaceLibraryCodePath(codePath, inWorkspace) || (inWorkspace && isBmlPath(codePath) && editableTargetOf(codePath) !== null);
}

async function editMeta(codePath: string, transform: Transform, output: vscode.OutputChannel): Promise<void> {
  if (!isEditableWorkspaceScript(codePath)) {
    log(output, `Refused metadata edit for non-workspace or non-library script path: ${String(codePath)}`);
    void showErrorMessage("Metadata can only be updated for BML library scripts inside the open workspace.");
    return;
  }
  const metaPath = metaPathOf(codePath);
  try {
    const text = await readTextFile(metaPath);
    if (text === null) {
      void showErrorMessage("This script has no metadata file yet. Use 'BML: Generate / Update Metadata' first.");
      return;
    }
    const updated = transform(text);
    if (updated === null) {
      void showErrorMessage("The metadata file is not valid JSON in the expected format; fix it first.");
      return;
    }
    if (updated !== text) await replaceTextFile(metaPath, updated);
  } catch (error) {
    log(output, `Could not update ${metaPath}`, error);
    void showErrorMessage(`Could not update the metadata file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** A path, a file from a menu, or a script row of the CPQ Explorer; without one, the active editor counts. */
type MetadataTarget = vscode.Uri | string | { path: string };

function resolveCodePath(target?: MetadataTarget): string | undefined {
  if (target === undefined) return activeScriptPath();
  const path = typeof target === "string" ? target : "fsPath" in target ? target.fsPath : target.path;
  return isMetaPath(path) ? path.replace(/-meta\.json$/i, ".bml") : path;
}

/** Tells the user when the script's commerce process is not selected; its metadata is then neither read nor changed. */
function isRefused(service: EnvironmentService, codePath: string): boolean {
  if (!service.isUnselected(codePath)) return false;
  void showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
  return true;
}

/** Creates the script's metadata file, or updates it from the code and the attributes and keeps what the user wrote. */
async function generateOrUpdateMetadata(codePath: string | undefined, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  const target = codePath === undefined ? null : editableTargetOf(codePath);
  if (codePath === undefined || target === null) {
    void showErrorMessage("Open a script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
  if (isRefused(service, codePath)) return;
  const metaPath = metaPathOf(codePath);
  try {
    const source = (await vscode.workspace.openTextDocument(vscode.Uri.file(codePath))).getText();
    const { kind, process, varName } = target;
    const knownAttributes = await loadKnownCommerceAttributes(codePath, process, output);
    const existing = await readTextFile(metaPath);
    if (existing !== null && parseMeta(existing).meta === null) {
      void showErrorMessage("The metadata file cannot be read, so it was not changed. Correct its JSON, or delete the file and run this again.");
      return;
    }
    const updated = regenerateMetaText(existing, source, kind, varName, knownAttributes, readCopy(codePath)?.origin.code);
    if (existing === null) await writeTextFile(metaPath, updated);
    else if (updated !== existing) await replaceTextFile(metaPath, updated);
    log(output, `${existing === null ? "Generated" : "Updated"} metadata for ${codePath}`);
    void vscode.window.showInformationMessage(existing === null ? "Metadata generated. Check the parameters and return type with 'BML: Open Script Panel'." : "Metadata updated from the script and the attributes.");
  } catch (error) {
    log(output, `Could not generate or update ${metaPath}`, error);
    void showErrorMessage(`Could not generate or update the metadata file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** From a row of the Explorer; the buttons and keys pass something else, and then the active script counts. */
const pathOfRow = (row: unknown): string | undefined => {
  const path = (row as { path?: unknown; scheme?: unknown } | undefined)?.scheme === undefined ? (row as { path?: unknown } | undefined)?.path : undefined;
  return typeof path === "string" && isBmlPath(path) ? path : undefined;
};

/** Opens the Script panel for the active script, or for the script of the active `-meta.json`. */
function openScriptPanel(): void {
  const active = vscode.window.activeTextEditor?.document.uri;
  const codePath = activeScriptPath();
  const uri = active !== undefined && isBmlPath(active.fsPath) ? active : codePath === undefined ? undefined : vscode.Uri.file(codePath);
  if (uri === undefined || !showScriptPanel(uri)) void showErrorMessage("Open a .bml script first.");
}

async function syncOnSave(document: vscode.TextDocument, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  if (!isBmlPath(document.uri.fsPath)) return;
  const codePath = document.uri.fsPath;
  if (!syncEnabled()) return;
  if (configTargetOf(codePath) !== null) return trackMetadataSync(codePath, () => syncConfigMeta(codePath, document.getText()));
  if (editableTargetOf(codePath) === null || service.isUnselected(codePath)) return;
  await trackMetadataSync(codePath, async () => {
    const sync = await loadMetaSync(codePath, output);
    await editMeta(codePath, (text) => sync(text, document.getText()), output);
  });
}

export function registerMetaCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel, service: EnvironmentService): void {
  const register = (id: CommandId, run: (...args: never[]) => unknown): void => {
    context.subscriptions.push(registerCommand(id, run));
  };
  // The last two are the names until 0.1.102: the quick fix and the user's shortcuts use them.
  for (const id of ["argano.bml.generateOrUpdateMetadata", COMMANDS.generateMetadata, "argano.bml.regenerateMetadata"] as const) {
    register(id, (target?: MetadataTarget) => {
      const codePath = resolveCodePath(target);
      const run = (): Promise<void> => generateOrUpdateMetadata(codePath, output, service);
      return codePath === undefined ? run() : trackMetadataSync(codePath, run);
    });
  }
  register(COMMANDS.addLibraryToMeta, (path: string, library: string) => editMeta(path, (t) => addLibraryToMetaText(t, library), output));
  register(COMMANDS.addAttributeToMeta, (path: string, name: string, list: AttributeList, oldName?: string, oldList?: AttributeList) =>
    editMeta(path, (t) => addAttributeToMetaText(t, name, list, oldName !== undefined && oldList !== undefined ? { name: oldName, list: oldList } : undefined), output));
  register(COMMANDS.addParameterToMeta, (path: string, name: string) => editMeta(path, (t) => addParameterToMetaText(t, name), output));
  register("argano.bml.editMetadata", (row?: unknown) => {
    const path = pathOfRow(row);
    return path === undefined ? openScriptPanel() : openExplorerScript(vscode.Uri.file(path));
  });
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => void syncOnSave(document, output, service)));
}
