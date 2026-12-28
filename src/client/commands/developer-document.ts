// "BML: Create Developer Document": asks an AI model to explain one script segment by segment and saves the result as Markdown in the
// environment's bml-developer-docs folder. The code goes to a model only through chooseModel (setting argano.bml.ai.scriptReview).

import { basename } from "node:path";
import * as vscode from "vscode";
import type { KnownCommerceAttributes } from "../../shared/attribute-lists.ts";
import { buildDocumentPrompt, developerDocumentPath, documentConsentText, parseDocumentReply, renderDeveloperDocument, scriptFacts } from "../../shared/developer-document.ts";
import type { DeveloperDocument } from "../../shared/developer-document.ts";
import { countLines, librarySummaryMode } from "../../shared/library-directory.ts";
import { parseMeta } from "../../shared/meta.ts";
import { scriptTargetOf } from "../../shared/pathing.ts";
import { estimateTokens } from "../../shared/script-review-prompt.ts";
import type { CalledLibrary, LibraryQuestion } from "../../shared/document-libraries.ts";
import type { LibraryUse, LibraryUseParams } from "../../shared/library-users.ts";
import { askForLibraries, calledLibraries, usageOf } from "../document-libraries.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../../shared/selected-processes.ts";
import { serverScriptDocumentPath, workspaceScriptOf } from "../../shared/open-workspace.ts";
import { processOfScript, workspaceTargetOf } from "../workspace-target.ts";
import { environmentRootOf } from "../../shared/validate.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, metaPathOf, replaceTextFile, writeTextFile } from "../files.ts";
import { openPanelTab, panelTabReady } from "../panel-link.ts";
import { withElapsed } from "../progress.ts";
import { chooseModel, explainNoModel } from "../lm-models.ts";
import type { LmChatModel } from "../lm-models.ts";
import { loadKnownCommerceAttributes, loadSystemNames } from "../meta-context.ts";
import { localDiagnostics, SCRIPT_REVIEW_MODEL_KEY, SCRIPT_REVIEW_SETTING } from "../script-review.ts";
import { requestWithRepair } from "../script-review-model.ts";
import { readLiveOrDiskText, resolveTargetUri } from "./validate.ts";

export interface DocumentDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  state: vscode.Memento;
  libraryUse: (params: LibraryUseParams) => Promise<LibraryUse>;
}

/** Where the document goes; null for a loose script outside an environment, whose document opens unsaved. */
export function documentPathOf(codePath: string): string | null {
  const script = workspaceScriptOf(codePath);
  if (script !== null) return serverScriptDocumentPath(script, processOfScript(script));
  const envRoot = environmentRootOf(codePath);
  const target = scriptTargetOf(codePath);
  return envRoot === null || target === null ? null : developerDocumentPath(envRoot, target);
}

export const showDocumentPreview = (path: string): Thenable<unknown> => vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(path));

/** Only a downloaded library has a Document tab; for the others the document opens in a preview. */
const hasTab = (codePath: string): boolean => workspaceScriptOf(codePath) === null;

/** An existing document can hold edits, so it is replaced only after a question, asked before anything is sent. */
async function mayWrite(path: string | null, uri: vscode.Uri): Promise<boolean> {
  if (path === null || !(await fileExists(vscode.Uri.file(path)))) return true;
  const answer = await vscode.window.showWarningMessage(`${basename(path)} already exists. Replace it with a new one?`, { modal: true, detail: "Changes you made in it are lost." }, "Open Existing", "Replace");
  if (answer === "Open Existing") await (hasTab(uri.fsPath) ? openPanelTab(uri, "document") : showDocumentPreview(path));
  return answer === "Replace";
}

const modelMode = (): ReturnType<typeof librarySummaryMode> => librarySummaryMode(vscode.workspace.getConfiguration("argano.bml").inspect<string>(SCRIPT_REVIEW_SETTING)?.globalValue);

async function pickModel(name: string, code: string, prompt: string, libraries: readonly CalledLibrary[], { state, output }: DocumentDeps): Promise<LmChatModel | null> {
  const tokens = estimateTokens(prompt);
  const choice = await chooseModel({
    mode: modelMode(),
    subject: `Developer document of ${name}`,
    fallback: "nothing was sent",
    consentTitle: documentConsentText(name, countLines(code), tokens, libraries),
    settingName: SCRIPT_REVIEW_SETTING,
    declineLabel: "Do not create",
    declineDetail: "Nothing is sent.",
    lastModelKey: SCRIPT_REVIEW_MODEL_KEY,
    state,
    output,
  });
  if (choice.model === null) {
    await explainNoModel(choice.reason, SCRIPT_REVIEW_SETTING);
    return null;
  }
  const limit = choice.model.maxInputTokens;
  if (limit === undefined || tokens <= limit) return choice.model;
  void vscode.window.showErrorMessage(`This script needs about ${tokens.toLocaleString("en-US")} tokens, more than ${choice.model.name} accepts (${limit.toLocaleString("en-US")}). Pick a model with a larger context${libraries.some((library) => library.code !== null) ? ", or leave out the code of the libraries" : ""}; nothing was sent.`);
  return null;
}

async function askModel(model: LmChatModel, name: string, code: string, prompt: string, question: LibraryQuestion, output: vscode.OutputChannel): Promise<DeveloperDocument | null> {
  return withElapsed({ location: vscode.ProgressLocation.Notification, title: `Writing the developer document of ${name}...`, cancellable: true }, async (_progress, token) => {
    const reply = await requestWithRepair(model, prompt, (text) => parseDocumentReply(text, code, question), "Developer document", token, output);
    if (token.isCancellationRequested) return null;
    if (reply.ok) return reply.value;
    log(output, `Developer document: the model's reply could not be used (${reply.error}). Raw reply:\n${reply.raw}`);
    void vscode.window.showErrorMessage(`The model's reply could not be used: ${reply.error} The raw reply is in the Oracle CPQ BML Workbench output.`);
    return null;
  });
}

async function saveAndShow(uri: vscode.Uri, path: string | null, markdown: string, output: vscode.OutputChannel): Promise<void> {
  if (path === null) {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: "markdown", content: markdown }));
    return;
  }
  // Through the editor when the file exists, so a replaced document can be undone in an open tab.
  if (await fileExists(vscode.Uri.file(path))) await replaceTextFile(path, markdown);
  else await writeTextFile(path, markdown);
  log(output, `Developer document saved to ${path}`);
  if (hasTab(uri.fsPath)) await panelTabReady(uri, "document", `The developer document of ${basename(uri.fsPath)} is ready.`);
  else {
    await showDocumentPreview(path);
    // A preview has no button of ours. Not awaited, because the message stays until the user answers.
    void vscode.window.showInformationMessage("The developer document is ready.", "Save as PDF").then((answer) => {
      if (answer !== undefined) void vscode.commands.executeCommand("argano.bml.saveDocumentAsPdf", vscode.Uri.file(path));
    });
  }
}

/** A Util library has no process, but it can read the environment's system attributes. */
async function knownAttributes(codePath: string, output: vscode.OutputChannel): Promise<KnownCommerceAttributes | undefined> {
  const process = (scriptTargetOf(codePath) ?? workspaceTargetOf(codePath))?.process ?? null;
  if (process !== null) return loadKnownCommerceAttributes(codePath, process, output);
  const system = environmentRootOf(codePath) === null && workspaceScriptOf(codePath) === null ? [] : await loadSystemNames(codePath);
  return system.length === 0 ? undefined : { mainDoc: new Set(), subDoc: new Set(), system: new Set(system) };
}

async function createDocument(uri: vscode.Uri, deps: DocumentDeps): Promise<void> {
  const codePath = uri.fsPath;
  const code = await readLiveOrDiskText(uri);
  if (code === null || code.trim() === "") return void vscode.window.showWarningMessage("The script is empty, so there is nothing to document.");
  const path = documentPathOf(codePath);
  if (!(await mayWrite(path, uri))) return;
  const name = basename(codePath).replace(/\.bml$/i, "");
  const metaText = await readLiveOrDiskText(metaPathOf(codePath));
  const { usedBy, uses } = await deps.libraryUse({ path: codePath, code });
  // With AI turned off nothing is made, so there is nothing to choose.
  const libraries = modelMode() === "never" ? [] : await askForLibraries(await calledLibraries(uses, { own: path, of: documentPathOf }), deps.state);
  if (libraries === null) return;
  const question = { libraries, wantsExample: usedBy !== null && usedBy.users.length + usedBy.hidden === 0 };
  const prompt = buildDocumentPrompt({ scriptName: name, code, meta: metaText, diagnostics: localDiagnostics(vscode.Uri.file(codePath)), question });
  const model = await pickModel(name, code, prompt, libraries, deps);
  if (model === null) return;
  const document = await askModel(model, name, code, prompt, question, deps.output);
  if (document === null) return;
  const known = await knownAttributes(codePath, deps.output);
  const facts = scriptFacts({ code, meta: metaText === null ? null : parseMeta(metaText).meta, known });
  // The Swedish locale writes a local date as 2026-12-24.
  const date = new Date().toLocaleDateString("sv-SE");
  const target = scriptTargetOf(codePath);
  // The real calls are read only now: the model never gets them.
  const usage = usedBy === null || target === null ? null : await usageOf(`${target.kind}.${target.varName}`, metaText === null ? null : parseMeta(metaText).meta, usedBy, path);
  await saveAndShow(uri, path, renderDeveloperDocument({ scriptName: name, document, code, facts, model: model.name, date, libraries, usage }), deps.output);
}

/** `source` is a file from an editor or File Explorer menu, or a script row of the CPQ Explorer; else the active editor counts. */
export async function createDeveloperDocumentCommand(deps: DocumentDeps, source?: vscode.Uri | { path?: string }): Promise<void> {
  const given = source === undefined ? undefined : "fsPath" in source ? source : source.path === undefined ? undefined : vscode.Uri.file(source.path);
  const uri = resolveTargetUri(given);
  if (uri === null) return void vscode.window.showWarningMessage("Open a .bml file to create its developer document.");
  if (deps.service.isUnselected(uri.fsPath)) return void vscode.window.showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
  try {
    await createDocument(uri, deps);
  } catch (error) {
    log(deps.output, `Developer document of ${uri.fsPath} failed`, error);
    void vscode.window.showErrorMessage(`Developer document failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
