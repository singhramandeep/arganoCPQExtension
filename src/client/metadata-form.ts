// Builds the metadata view for a script and applies the messages its form posts. Shared by the Metadata panel and the `-meta.json` editor.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseMeta, serializeMeta } from "../shared/meta.ts";
import type { ScriptMeta } from "../shared/meta.ts";
import { addMetaEntry, applyFormFields, buildMetaPanelModel, isMetadataFormMessage, removeMetaEntry, usedNames } from "../shared/meta-panel-model.ts";
import type { EditResult, MetadataFormMessage } from "../shared/meta-panel-model.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { COMMANDS } from "../shared/quick-fixes.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { fileExists, log, metaPathOf, replaceTextFile } from "./files.ts";
import { readAiSummaryForTarget } from "./library-directory.ts";
import { trackMetadataSync } from "./metadata-sync.ts";
import { loadAttributeRows, loadKnownCommerceAttributes, loadLibraries, loadSystemNames } from "./meta-context.ts";
import { scriptRules } from "./script-rules.ts";
import { checksButtonHtml, metadataErrorHtml, metadataFormHtml, metadataListsHtml, metadataMissingHtml, serverLinkHtml } from "./webviews/metadata-html.ts";
import { serverLinkOf } from "./server-link.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import type { MetadataView } from "./webviews/metadata-presenter.ts";

/** The script's code as it is in the editor (unsaved typing included); empty when the file does not exist. */
async function currentSource(codePath: string): Promise<string> {
  const uri = vscode.Uri.file(codePath);
  return (await fileExists(uri)) ? (await vscode.workspace.openTextDocument(uri)).getText() : "";
}

export async function buildMetadataView(target: ScriptTarget, webview: vscode.Webview, output: vscode.OutputChannel, deps: ServerLinkDeps, details = ""): Promise<MetadataView> {
  const { service } = deps;
  const nonce = randomBytes(16).toString("hex");
  const cspSource = webview.cspSource;
  const place = service.placeOf(target.codePath);
  if (service.isUnselected(target.codePath)) return { html: metadataErrorHtml({ errors: [PROCESS_NOT_SELECTED_MESSAGE], place, nonce, cspSource }) };
  const link = serverLinkOf(target, deps);
  const { isLeftOut } = scriptRules(target.codePath, output);
  const metaUri = vscode.Uri.file(metaPathOf(target.codePath));
  if (!(await fileExists(metaUri))) return { html: metadataMissingHtml({ variableName: target.varName, link, isLeftOut, place, nonce, cspSource }) };
  const { meta, errors } = parseMeta((await vscode.workspace.openTextDocument(metaUri)).getText());
  if (meta === null) return { html: metadataErrorHtml({ errors, link, isLeftOut, place, nonce, cspSource }) };
  const [source, knownAttributes, systemNames, attributeRows, libraries] = await Promise.all([
    currentSource(target.codePath),
    loadKnownCommerceAttributes(target.codePath, target.process, output),
    loadSystemNames(target.codePath),
    loadAttributeRows(target, service.selectedProcesses(target.codePath), output),
    loadLibraries(target),
  ]);
  const model = buildMetaPanelModel({ meta, kind: target.kind, source, knownAttributes, systemNames, attributeRows, libraries });
  const aiSummary = readAiSummaryForTarget(target);
  const isProcessKnown = target.kind === "util" || target.process !== null;
  const fields = { name: meta.name, description: meta.description, returnType: meta.returnType, parameters: meta.parameters };
  return {
    html: metadataFormHtml({ meta, kind: target.kind, codePath: target.codePath, model, isProcessKnown, aiSummary, link, isLeftOut, details, place, nonce, cspSource }),
    place,
    update: { type: "update", details, lists: metadataListsHtml({ kind: target.kind, model, isProcessKnown, namesFromCpq: meta.namesFromCpq }), link: serverLinkHtml(link), checks: checksButtonHtml(isLeftOut), fields },
  };
}

/** Applies `change` to the saved metadata; a refusal is shown on the page instead of saving. Changes run one after another, also with Generate / Update Metadata. */
function editMeta(target: ScriptTarget, webview: vscode.Webview, change: (meta: ScriptMeta) => Promise<EditResult>): Promise<void> {
  return trackMetadataSync(target.codePath, () => changeMeta(target, webview, change));
}

async function changeMeta(target: ScriptTarget, webview: vscode.Webview, change: (meta: ScriptMeta) => Promise<EditResult>): Promise<void> {
  const metaPath = metaPathOf(target.codePath);
  const { meta, errors } = parseMeta((await vscode.workspace.openTextDocument(vscode.Uri.file(metaPath))).getText());
  const result: EditResult = meta === null ? { error: errors[0] ?? "The metadata file is not valid." } : await change(meta);
  if ("error" in result) await webview.postMessage({ type: "error", message: result.error });
  else {
    await replaceTextFile(metaPath, serializeMeta(result.meta));
    await webview.postMessage({ type: "saved" });
  }
}

async function applyMessage(target: ScriptTarget, message: MetadataFormMessage, webview: vscode.Webview, output: vscode.OutputChannel): Promise<void> {
  const metaUri = vscode.Uri.file(metaPathOf(target.codePath));
  switch (message.type) {
    case "generate":
      return void (await vscode.commands.executeCommand(COMMANDS.generateMetadata, target.codePath));
    case "openText":
      return void (await vscode.commands.executeCommand("vscode.openWith", metaUri, "default"));
    case "getLatest":
      return void (await vscode.commands.executeCommand(COMMANDS.getLatest, vscode.Uri.file(target.codePath)));
    case "revert":
      return void (await vscode.commands.executeCommand("argano.bml.revertToFetched", vscode.Uri.file(target.codePath)));
    case "leaveOut":
      return void (await vscode.commands.executeCommand(COMMANDS.leaveOutOfChecks, vscode.Uri.file(target.codePath)));
    case "include":
      return void (await vscode.commands.executeCommand(COMMANDS.includeInChecks, vscode.Uri.file(target.codePath)));
    case "setFields":
      return editMeta(target, webview, async (meta) => applyFormFields(meta, message.fields));
    case "add":
      return editMeta(target, webview, async (meta) => {
        const knownAttributes = await loadKnownCommerceAttributes(target.codePath, target.process, output);
        return addMetaEntry(meta, { kind: target.kind, list: message.list, name: message.name, knownAttributes });
      });
    case "remove":
      return editMeta(target, webview, async (meta) => {
        const known = await loadKnownCommerceAttributes(target.codePath, target.process, output);
        const used = usedNames(meta, target.kind, await currentSource(target.codePath), known)[message.list];
        return removeMetaEntry(meta, { list: message.list, name: message.name, used });
      });
  }
}

export async function handleMetadataFormMessage(target: ScriptTarget, message: unknown, webview: vscode.Webview, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  if (!isMetadataFormMessage(message)) {
    log(output, `Metadata form sent an unexpected message for ${target.codePath}: ${JSON.stringify(message)}`);
    return;
  }
  if (message.type !== "openText" && service.isUnselected(target.codePath)) return void (await webview.postMessage({ type: "error", message: PROCESS_NOT_SELECTED_MESSAGE }));
  try {
    await applyMessage(target, message, webview, output);
  } catch (error) {
    log(output, `Metadata form action '${message.type}' failed for ${target.codePath}`, error);
    void vscode.window.showErrorMessage(`Metadata form: ${error instanceof Error ? error.message : String(error)}`);
  }
}
