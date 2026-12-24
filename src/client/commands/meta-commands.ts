// Commands that create or change a script's `-meta.json`: generate, quick fixes, form, and on-save sync.

import * as vscode from "vscode";
import { addAttributeToMetaText, addLibraryToMetaText, addParameterToMetaText, buildMetadata, regenerateMetaText } from "../../shared/meta-actions.ts";
import type { AttributeList } from "../../shared/meta-actions.ts";
import { serializeMeta } from "../../shared/meta.ts";
import { classifyScriptFile, isWorkspaceLibraryCodePath, scriptTargetOf } from "../../shared/pathing.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../../shared/selected-processes.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, metaPathOf, readTextFile, replaceTextFile, writeTextFile } from "../files.ts";
import { loadKnownCommerceAttributes } from "../meta-context.ts";
import { loadMetaSync, syncEnabled, trackMetadataSync } from "../metadata-sync.ts";
import { showMetadataPanel } from "../metadata-panel.ts";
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
  return isWorkspaceLibraryCodePath(codePath, inWorkspace);
}

async function editMeta(codePath: string, transform: Transform, output: vscode.OutputChannel): Promise<void> {
  if (!isEditableWorkspaceScript(codePath)) {
    log(output, `Refused metadata edit for non-workspace or non-library script path: ${String(codePath)}`);
    void vscode.window.showErrorMessage("Metadata can only be updated for BML library scripts inside the open workspace.");
    return;
  }
  const metaPath = metaPathOf(codePath);
  try {
    const text = await readTextFile(metaPath);
    if (text === null) {
      void vscode.window.showErrorMessage("This script has no metadata file yet. Use 'Generate metadata file' first.");
      return;
    }
    const updated = transform(text);
    if (updated === null) {
      void vscode.window.showErrorMessage("The metadata file is not valid JSON in the expected format; fix it first.");
      return;
    }
    if (updated !== text) await replaceTextFile(metaPath, updated);
  } catch (error) {
    log(output, `Could not update ${metaPath}`, error);
    void vscode.window.showErrorMessage(`Could not update the metadata file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function resolveCodePath(target?: vscode.Uri | string): string | undefined {
  if (typeof target === "string") return target;
  if (target !== undefined) return isMetaPath(target.fsPath) ? target.fsPath.replace(/-meta\.json$/i, ".bml") : target.fsPath;
  return activeScriptPath();
}

/** Tells the user when the script's commerce process is not selected; its metadata is then neither read nor changed. */
function isRefused(service: EnvironmentService, codePath: string): boolean {
  if (!service.isUnselected(codePath)) return false;
  void vscode.window.showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
  return true;
}

async function generateMetadata(target: vscode.Uri | string | undefined, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  const codePath = resolveCodePath(target);
  const classified = codePath === undefined ? null : classifyScriptFile(codePath);
  if (codePath === undefined || classified === null) {
    void vscode.window.showErrorMessage("Open a script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
  if (isRefused(service, codePath)) return;
  const metaPath = metaPathOf(codePath);
  if (await fileExists(vscode.Uri.file(metaPath))) {
    void vscode.window.showInformationMessage("This script already has a metadata file. Use 'BML: Regenerate Metadata File' to update it.");
    return;
  }
  try {
    const source = (await vscode.workspace.openTextDocument(vscode.Uri.file(codePath))).getText();
    const knownAttributes = await loadKnownCommerceAttributes(codePath, classified.location.process, output);
    const meta = buildMetadata({ kind: classified.location.kind, variableName: classified.location.varName, source, knownAttributes });
    await writeTextFile(metaPath, serializeMeta(meta));
    void vscode.window.showInformationMessage("Metadata generated. Check the parameters and return type with 'BML: Edit Metadata'.");
  } catch (error) {
    log(output, `Could not generate ${metaPath}`, error);
    void vscode.window.showErrorMessage(`Could not generate the metadata file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function regenerateMetadata(target: vscode.Uri | string | undefined, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  const codePath = resolveCodePath(target);
  const classified = codePath === undefined ? null : classifyScriptFile(codePath);
  if (codePath === undefined || classified === null) {
    void vscode.window.showErrorMessage("Select a .bml script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
  if (isRefused(service, codePath)) return;
  const metaPath = metaPathOf(codePath);
  try {
    const source = (await vscode.workspace.openTextDocument(vscode.Uri.file(codePath))).getText();
    const existing = await readTextFile(metaPath);
    const knownAttributes = await loadKnownCommerceAttributes(codePath, classified.location.process, output);
    const updated = regenerateMetaText(existing, source, classified.location.kind, classified.location.varName, knownAttributes);
    if (existing === null) await writeTextFile(metaPath, updated);
    else if (updated !== existing) await replaceTextFile(metaPath, updated);
    log(output, `Regenerated metadata for ${codePath}`);
    void vscode.window.showInformationMessage("Metadata regenerated from script and attributes.");
  } catch (error) {
    log(output, `Could not regenerate ${metaPath}`, error);
    void vscode.window.showErrorMessage(`Could not regenerate the metadata file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Opens the Metadata panel for the active script; it shows a Generate button when the script has no metadata file. */
function openMetadataForm(): void {
  const codePath = activeScriptPath();
  const target = codePath === undefined ? null : scriptTargetOf(codePath);
  if (target === null) {
    void vscode.window.showErrorMessage("Open a script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
  showMetadataPanel(target);
}

async function syncOnSave(document: vscode.TextDocument, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  if (!isBmlPath(document.uri.fsPath)) return;
  const codePath = document.uri.fsPath;
  if (!syncEnabled()) return;
  if (classifyScriptFile(codePath) === null || service.isUnselected(codePath)) return;
  await trackMetadataSync(codePath, async () => {
    const sync = await loadMetaSync(codePath, output);
    await editMeta(codePath, (text) => sync(text, document.getText()), output);
  });
}

export function registerMetaCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel, service: EnvironmentService): void {
  const register = (id: string, run: (...args: never[]) => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, run));
  };
  register(COMMANDS.generateMetadata, (target?: vscode.Uri | string) => generateMetadata(target, output, service));
  register("argano.bml.regenerateMetadata", (target?: vscode.Uri | string) => {
    const codePath = resolveCodePath(target);
    return codePath === undefined ? regenerateMetadata(target, output, service) : trackMetadataSync(codePath, () => regenerateMetadata(codePath, output, service));
  });
  register(COMMANDS.addLibraryToMeta, (path: string, library: string) => editMeta(path, (t) => addLibraryToMetaText(t, library), output));
  register(COMMANDS.addAttributeToMeta, (path: string, name: string, list: AttributeList, oldName?: string, oldList?: AttributeList) =>
    editMeta(path, (t) => addAttributeToMetaText(t, name, list, oldName !== undefined && oldList !== undefined ? { name: oldName, list: oldList } : undefined), output));
  register(COMMANDS.addParameterToMeta, (path: string, name: string) => editMeta(path, (t) => addParameterToMetaText(t, name), output));
  register("argano.bml.editMetadata", () => openMetadataForm());
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => void syncOnSave(document, output, service)));
}
