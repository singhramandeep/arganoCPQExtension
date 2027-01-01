// Builds the metadata view for a script and applies the messages its form posts. Shared by the Script panel and the `-meta.json` editor.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseMeta, serializeMeta } from "../shared/meta.ts";
import type { ParsedMeta, ScriptMeta } from "../shared/meta.ts";
import { addConfigName, configMeta, removeConfigName } from "../shared/config-meta.ts";
import { addMetaEntry, applyFormFields, buildMetaPanelModel, isMetadataFormMessage, removeMetaEntry, usedNames } from "../shared/meta-panel-model.ts";
import type { EditResult, MetadataFormMessage } from "../shared/meta-panel-model.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { COMMANDS } from "../shared/quick-fixes.ts";
import { showErrorMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { fileExists, log, metaPathOf, replaceTextFile, writeTextFile } from "./files.ts";
import { loadConfigModel } from "./config-meta-form.ts";
import { readCopy, syncConfigMeta } from "./open-workspace.ts";
import type { ConfigTarget, MetaTarget } from "./workspace-target.ts";
import { readAiSummaryForTarget } from "./library-directory.ts";
import { trackMetadataSync } from "./metadata-sync.ts";
import { loadAttributeRows, loadKnownCommerceAttributes, loadLibraries, loadSystemNames } from "./meta-context.ts";
import { scriptRules } from "./script-rules.ts";
import { checksButtonHtml, metadataErrorHtml, metadataFormHtml, metadataListsHtml, metadataMissingHtml, metadataNoticeTabHtml, metadataTabHtml, serverLinkHtml } from "./webviews/metadata-html.ts";
import type { MetadataFormInput } from "./webviews/metadata-html.ts";
import { serverLinkOf } from "./server-link.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import type { MetadataFormUpdate, MetadataView } from "./webviews/metadata-presenter.ts";

/** The script's code as it is in the editor (unsaved typing included); empty when the file does not exist. */
async function currentSource(codePath: string): Promise<string> {
  const uri = vscode.Uri.file(codePath);
  return (await fileExists(uri)) ? (await vscode.workspace.openTextDocument(uri)).getText() : "";
}

interface FormData {
  form: Pick<MetadataFormInput, "meta" | "kind" | "codePath" | "model" | "isProcessKnown" | "aiSummary">;
  update: Pick<MetadataFormUpdate, "type" | "lists" | "fields">;
}

/** The metadata as the next change finds it. That of a configuration copy follows its code, also before there is a file. */
async function currentMeta(target: MetaTarget): Promise<ParsedMeta> {
  const metaUri = vscode.Uri.file(metaPathOf(target.codePath));
  if (target.kind !== "configuration") return parseMeta((await vscode.workspace.openTextDocument(metaUri)).getText());
  const saved = (await fileExists(metaUri)) ? parseMeta((await vscode.workspace.openTextDocument(metaUri)).getText()) : { meta: null, errors: [] };
  if (saved.errors.length > 0) return saved;
  return { meta: configMeta(await currentSource(target.codePath), target.varName, saved.meta), errors: [] };
}

async function readConfigForm(target: ConfigTarget, isInPanel: boolean): Promise<FormData | { errors: string[]; isUnselected: boolean }> {
  const { meta, errors } = await currentMeta(target);
  if (meta === null) return { errors, isUnselected: false };
  const model = await loadConfigModel(target.codePath, await currentSource(target.codePath), meta, readCopy(target.codePath)?.origin.code ?? "");
  const fields = { name: meta.name, description: meta.description, returnType: meta.returnType, parameters: meta.parameters };
  return {
    form: { meta, kind: target.kind, codePath: target.codePath, model },
    update: { type: "update", lists: metadataListsHtml({ kind: target.kind, model, isInPanel }), fields },
  };
}

/** The form's data, or why there is no form. */
async function readForm(target: MetaTarget, output: vscode.OutputChannel, service: EnvironmentService, isInPanel: boolean): Promise<FormData | "missing" | { errors: string[]; isUnselected: boolean }> {
  if (target.kind === "configuration") return readConfigForm(target, isInPanel);
  if (service.isUnselected(target.codePath)) return { errors: [PROCESS_NOT_SELECTED_MESSAGE], isUnselected: true };
  const metaUri = vscode.Uri.file(metaPathOf(target.codePath));
  if (!(await fileExists(metaUri))) return "missing";
  const { meta, errors } = parseMeta((await vscode.workspace.openTextDocument(metaUri)).getText());
  if (meta === null) return { errors, isUnselected: false };
  const [source, knownAttributes, systemNames, attributeRows, libraries] = await Promise.all([
    currentSource(target.codePath),
    loadKnownCommerceAttributes(target.codePath, target.process, output),
    loadSystemNames(target.codePath),
    loadAttributeRows(target, service.selectedProcesses(target.codePath), output),
    loadLibraries(target),
  ]);
  const model = buildMetaPanelModel({ meta, kind: target.kind, source, knownAttributes, systemNames, attributeRows, libraries });
  const isProcessKnown = target.kind === "util" || target.process !== null;
  const fields = { name: meta.name, description: meta.description, returnType: meta.returnType, parameters: meta.parameters };
  return {
    form: { meta, kind: target.kind, codePath: target.codePath, model, isProcessKnown, aiSummary: readAiSummaryForTarget(target) },
    update: { type: "update", lists: metadataListsHtml({ kind: target.kind, model, isProcessKnown, namesFromCpq: meta.namesFromCpq, isInPanel }), fields },
  };
}

export async function buildMetadataView(target: MetaTarget, webview: vscode.Webview, output: vscode.OutputChannel, deps: ServerLinkDeps): Promise<MetadataView> {
  const place = deps.service.placeOf(target.codePath);
  const shared = { place, nonce: randomBytes(16).toString("hex"), cspSource: webview.cspSource };
  const read = await readForm(target, output, deps.service, false);
  if (read !== "missing" && "errors" in read && read.isUnselected) return { html: metadataErrorHtml({ errors: read.errors, ...shared }) };
  const link = target.kind === "configuration" ? null : serverLinkOf(target, deps);
  const { isLeftOut } = scriptRules(target.codePath, output);
  if (read === "missing") return { html: metadataMissingHtml({ variableName: target.varName, link, isLeftOut, ...shared }) };
  if ("errors" in read) return { html: metadataErrorHtml({ errors: read.errors, link, isLeftOut, ...shared }) };
  return {
    html: metadataFormHtml({ ...read.form, link, isLeftOut, ...shared }),
    place,
    update: { ...read.update, details: "", link: serverLinkHtml(link), checks: checksButtonHtml(isLeftOut) },
  };
}

/** The content of the Metadata tab. With `update` it is the form, which can be updated without losing what the user types. */
export interface MetadataTab {
  html: string;
  update?: MetadataFormUpdate;
}

/** `details` is the HTML above the form of a copy in the Open Workspace. */
export async function buildMetadataTab(target: MetaTarget, output: vscode.OutputChannel, service: EnvironmentService, details = ""): Promise<MetadataTab> {
  const read = await readForm(target, output, service, true);
  if (read === "missing" || "errors" in read) return { html: `${details}${metadataNoticeTabHtml(read)}` };
  return { html: metadataTabHtml({ ...read.form, details }), update: { ...read.update, details } };
}

/** Applies `change` to the saved metadata; a refusal is shown on the page instead of saving. Changes run one after another, also with Generate / Update Metadata. */
function editMeta(target: MetaTarget, webview: vscode.Webview, change: (meta: ScriptMeta) => Promise<EditResult>): Promise<void> {
  return trackMetadataSync(target.codePath, () => changeMeta(target, webview, change));
}

async function changeMeta(target: MetaTarget, webview: vscode.Webview, change: (meta: ScriptMeta) => Promise<EditResult>): Promise<void> {
  const metaPath = metaPathOf(target.codePath);
  const { meta, errors } = await currentMeta(target);
  const result: EditResult = meta === null ? { error: errors[0] ?? "The metadata file is not valid." } : await change(meta);
  if ("error" in result) await webview.postMessage({ type: "error", message: result.error });
  else {
    const text = serializeMeta(target.kind === "configuration" ? configMeta(await currentSource(target.codePath), target.varName, result.meta) : result.meta);
    if (await fileExists(vscode.Uri.file(metaPath))) await replaceTextFile(metaPath, text);
    else await writeTextFile(metaPath, text);
    await webview.postMessage({ type: "saved" });
  }
}

async function changeName(target: MetaTarget, { type, list, name }: Extract<MetadataFormMessage, { type: "add" | "remove" }>, meta: ScriptMeta, output: vscode.OutputChannel): Promise<EditResult> {
  if (target.kind === "configuration") {
    if (list !== "configAttributes" && list !== "libraryFunctions") return { error: "Configuration has no such list." };
    return type === "add" ? addConfigName(meta, list, name) : removeConfigName(meta, name, await currentSource(target.codePath));
  }
  if (list === "configAttributes") return { error: "Only configuration has this list." };
  const knownAttributes = await loadKnownCommerceAttributes(target.codePath, target.process, output);
  if (type === "add") return addMetaEntry(meta, { kind: target.kind, list, name, knownAttributes });
  return removeMetaEntry(meta, { list, name, used: usedNames(meta, target.kind, await currentSource(target.codePath), knownAttributes)[list] });
}

async function applyMessage(target: MetaTarget, message: MetadataFormMessage, webview: vscode.Webview, output: vscode.OutputChannel): Promise<void> {
  const metaUri = vscode.Uri.file(metaPathOf(target.codePath));
  switch (message.type) {
    case "generate":
      return void (await vscode.commands.executeCommand(COMMANDS.generateMetadata, target.codePath));
    case "openText":
      // The form of a configuration copy is also shown before it has a file.
      if (target.kind === "configuration" && !(await fileExists(metaUri))) await syncConfigMeta(target.codePath, await currentSource(target.codePath));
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
    case "remove":
      return editMeta(target, webview, (meta) => changeName(target, message, meta, output));
  }
}

export async function handleMetadataFormMessage(target: MetaTarget, message: unknown, webview: vscode.Webview, output: vscode.OutputChannel, service: EnvironmentService): Promise<void> {
  if (!isMetadataFormMessage(message)) {
    log(output, `Metadata form sent an unexpected message for ${target.codePath}: ${JSON.stringify(message)}`);
    return;
  }
  if (message.type !== "openText" && service.isUnselected(target.codePath)) return void (await webview.postMessage({ type: "error", message: PROCESS_NOT_SELECTED_MESSAGE }));
  try {
    await applyMessage(target, message, webview, output);
  } catch (error) {
    log(output, `Metadata form action '${message.type}' failed for ${target.codePath}`, error);
    void showErrorMessage(`Metadata form: ${error instanceof Error ? error.message : String(error)}`);
  }
}
