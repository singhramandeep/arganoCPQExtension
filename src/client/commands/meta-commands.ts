// Commands that create or change a script's `-meta.json`: generate, quick fixes, form, and on-save sync.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import * as vscode from "vscode";
import type { ProcessAttributesFile } from "../../shared/attributes.ts";
import { addAttributeToMetaText, addLibraryToMetaText, addParameterToMetaText, buildMetadata, regenerateMetaText, syncMetaText } from "../../shared/meta-actions.ts";
import type { AttributeList, KnownCommerceAttributes } from "../../shared/meta-actions.ts";
import { parseMeta, serializeMeta } from "../../shared/meta.ts";
import { classifyScriptFile, environmentRoot } from "../../shared/pathing.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { fileExists, log, metaPathOf, readTextFile, replaceTextFile, writeTextFile } from "../files.ts";
import { metadataFormHtml } from "../webviews/metadata-html.ts";

type Transform = (text: string) => string | null;

function activeScriptPath(): string | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (document === undefined) return undefined;
  const path = document.uri.fsPath;
  return path.endsWith("-meta.json") ? path.replace(/-meta\.json$/, ".bml") : path;
}

async function editMeta(codePath: string, transform: Transform, output: vscode.OutputChannel): Promise<void> {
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
  if (target !== undefined) return target.fsPath.endsWith("-meta.json") ? target.fsPath.replace(/-meta\.json$/, ".bml") : target.fsPath;
  return activeScriptPath();
}

async function generateMetadata(target: vscode.Uri | string | undefined, output: vscode.OutputChannel): Promise<void> {
  const codePath = resolveCodePath(target);
  const classified = codePath === undefined ? null : classifyScriptFile(codePath);
  if (codePath === undefined || classified === null) {
    void vscode.window.showErrorMessage("Open a script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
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

async function regenerateMetadata(target: vscode.Uri | string | undefined, output: vscode.OutputChannel): Promise<void> {
  const codePath = resolveCodePath(target);
  const classified = codePath === undefined ? null : classifyScriptFile(codePath);
  if (codePath === undefined || classified === null) {
    void vscode.window.showErrorMessage("Select a .bml script inside developerTools/bmlLibrary/<name>/ or a commerce libraries/<name>/ folder first.");
    return;
  }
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

async function openMetadataForm(context: vscode.ExtensionContext, output: vscode.OutputChannel): Promise<void> {
  const codePath = activeScriptPath();
  const classified = codePath === undefined ? null : classifyScriptFile(codePath);
  const text = codePath === undefined ? null : await readTextFile(metaPathOf(codePath));
  if (codePath === undefined || classified === null || text === null) {
    void vscode.window.showErrorMessage("Open a script that has a metadata file (use 'Generate metadata file' if it has none).");
    return;
  }
  const { meta, errors } = parseMeta(text);
  if (meta === null) {
    void vscode.window.showErrorMessage(`The metadata file is invalid: ${errors[0]}`);
    return;
  }
  const panel = vscode.window.createWebviewPanel("argano.bml.metadata", `Metadata: ${meta.variableName}`, vscode.ViewColumn.Beside, { enableScripts: true });
  panel.webview.html = metadataFormHtml({ meta, kind: classified.location.kind, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
  panel.webview.onDidReceiveMessage(
    async (message: { type?: string; meta?: unknown }) => {
      if (message.type !== "save") return;
      const checked = parseMeta(JSON.stringify(message.meta));
      if (checked.meta === null) {
        void vscode.window.showErrorMessage(`Not saved: ${checked.errors[0]}`);
        return;
      }
      await replaceTextFile(metaPathOf(codePath), serializeMeta(checked.meta));
      void vscode.window.showInformationMessage("Metadata saved.");
    },
    undefined,
    context.subscriptions,
  );
}

async function loadKnownCommerceAttributes(
  bmlPath: string,
  processVarName: string | null,
  output: vscode.OutputChannel,
): Promise<KnownCommerceAttributes | undefined> {
  if (processVarName === null) return undefined;
  const attributesPath = join(environmentRoot(bmlPath, new Set()), "metadata", processVarName, "attributes.json");
  const raw = await readTextFile(attributesPath);
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<ProcessAttributesFile>;
    if (!Array.isArray(parsed.transaction) || !Array.isArray(parsed.transactionLine)) return undefined;
    return {
      mainDoc: new Set(parsed.transaction.map((a) => a.variableName)),
      subDoc: new Set(parsed.transactionLine.map((a) => a.variableName)),
    };
  } catch (error) {
    log(output, `Could not parse ${attributesPath}`, error);
    return undefined;
  }
}

async function syncOnSave(document: vscode.TextDocument, output: vscode.OutputChannel): Promise<void> {
  if (!document.uri.fsPath.endsWith(".bml")) return;
  if (!vscode.workspace.getConfiguration("argano.bml").get<boolean>("syncMetadataOnSave", true)) return;
  const classified = classifyScriptFile(document.uri.fsPath);
  if (classified === null) return;
  const knownAttributes = await loadKnownCommerceAttributes(document.uri.fsPath, classified.location.process, output);
  await editMeta(document.uri.fsPath, (text) => syncMetaText(text, document.getText(), knownAttributes) ?? text, output);
}

export function registerMetaCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const register = (id: string, run: (...args: never[]) => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, run));
  };
  register(COMMANDS.generateMetadata, (target?: vscode.Uri | string) => generateMetadata(target, output));
  register("argano.bml.regenerateMetadata", (target?: vscode.Uri | string) => regenerateMetadata(target, output));
  register(COMMANDS.addLibraryToMeta, (path: string, library: string) => editMeta(path, (t) => addLibraryToMetaText(t, library), output));
  register(COMMANDS.addAttributeToMeta, (path: string, name: string, list: AttributeList) => editMeta(path, (t) => addAttributeToMetaText(t, name, list), output));
  register(COMMANDS.addParameterToMeta, (path: string, name: string) => editMeta(path, (t) => addParameterToMetaText(t, name), output));
  register("argano.bml.editMetadata", () => openMetadataForm(context, output));
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => void syncOnSave(document, output)));
}
