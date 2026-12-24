// "BML: Regenerate Code" - uses a user-approved AI model to rewrite a BML script more efficiently, showing a diff before applying unsaved.

import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import * as vscode from "vscode";
import { countLines, librarySummaryMode } from "../../shared/library-directory.ts";
import { parse } from "../../shared/parser.ts";
import { buildRegeneratePrompt, extractRegeneratedCode, regenerateConsentText } from "../../shared/regenerate-code.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../../shared/selected-processes.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf } from "../files.ts";
import { chooseModel, completeWithModel } from "../lm-models.ts";
import type { LmChatModel } from "../lm-models.ts";
import { SCRIPT_REVIEW_SETTING } from "../script-review.ts";
import { openBmlEditor, replaceActiveBml } from "./code-actions.ts";

const LAST_MODEL_KEY = "argano.bml.scriptReviewModelId";
const DIFF_SCHEME = "bml-regenerate";

class RegenerateDiffProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly contents = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  set(uri: vscode.Uri, text: string): void {
    this.contents.set(uri.toString(), text);
    this.emitter.fire(uri);
  }

  delete(uri: vscode.Uri): void {
    this.contents.delete(uri.toString());
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "";
  }

  dispose(): void {
    this.contents.clear();
    this.emitter.dispose();
  }
}

function readSiblingMeta(codePath: string, output: vscode.OutputChannel): string | undefined {
  const metaPath = metaPathOf(codePath);
  if (!existsSync(metaPath)) return undefined;
  try {
    return readFileSync(metaPath, "utf8");
  } catch (error) {
    log(output, `Could not read metadata ${metaPath}`, error);
    return undefined;
  }
}

function syntaxErrorsOf(code: string): string[] {
  return parse(code).diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
}

async function generateWithRetry(
  model: LmChatModel,
  fileName: string,
  code: string,
  metaJson: string | undefined,
  token: vscode.CancellationToken,
): Promise<{ rewritten: string; errors: string[] } | null> {
  const firstPrompt = buildRegeneratePrompt({ fileName, code, metaJson });
  let rewritten = extractRegeneratedCode(await completeWithModel(model, firstPrompt, token));
  if (rewritten === null || token.isCancellationRequested) return null;
  let errors = syntaxErrorsOf(rewritten);
  if (errors.length === 0) return { rewritten, errors };

  const retryPrompt = buildRegeneratePrompt({ fileName, code, metaJson, previousErrors: errors });
  const retried = extractRegeneratedCode(await completeWithModel(model, retryPrompt, token));
  if (retried !== null && !token.isCancellationRequested) {
    rewritten = retried;
    errors = syntaxErrorsOf(rewritten);
  }
  return { rewritten, errors };
}

async function pickRegenerateModel(
  fileName: string,
  code: string,
  deps: { state: vscode.Memento; output: vscode.OutputChannel },
): Promise<LmChatModel | null> {
  const choice = await chooseModel({
    mode: librarySummaryMode(vscode.workspace.getConfiguration("argano.bml").inspect<string>(SCRIPT_REVIEW_SETTING)?.globalValue),
    subject: `Regenerate code for ${fileName}`,
    fallback: "nothing was sent",
    consentTitle: regenerateConsentText(fileName, countLines(code), code.length),
    settingName: SCRIPT_REVIEW_SETTING,
    declineLabel: "Do not regenerate",
    declineDetail: "Nothing is sent.",
    lastModelKey: LAST_MODEL_KEY,
    state: deps.state,
    output: deps.output,
  });
  if (choice.model !== null) return choice.model;
  if (choice.reason === "never") {
    const open = await vscode.window.showInformationMessage(`AI script features are turned off (argano.bml.${SCRIPT_REVIEW_SETTING} is "never").`, "Open Setting");
    if (open === "Open Setting") void vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${SCRIPT_REVIEW_SETTING}`);
  } else if (choice.reason === "no-models") {
    void vscode.window.showInformationMessage("No AI language model is available in VS Code.");
  }
  return null;
}

async function previewAndApply(
  provider: RegenerateDiffProvider,
  doc: vscode.TextDocument,
  fileName: string,
  result: { rewritten: string; errors: string[] },
  output: vscode.OutputChannel,
): Promise<void> {
  const previewUri = vscode.Uri.parse(`${DIFF_SCHEME}:/${encodeURIComponent(fileName)}?t=${Date.now()}`);
  provider.set(previewUri, result.rewritten);
  await vscode.commands.executeCommand("vscode.diff", doc.uri, previewUri, `${fileName} (Original ↔ Regenerated)`);

  const warning = result.errors.length > 0 ? ` (${result.errors.length} syntax issue(s) remain — review carefully)` : "";
  const action = await vscode.window.showInformationMessage(`Regenerated ${fileName}${warning}. Apply to file (unsaved)?`, "Apply to file (unsaved)", "Discard");
  if (action === "Apply to file (unsaved)") {
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(doc.uri));
    await replaceActiveBml(editor, result.rewritten);
    log(output, `Applied regenerated code (unsaved) to ${doc.uri.fsPath}`);
  }
  provider.delete(previewUri);
}

async function runRegenerate(
  provider: RegenerateDiffProvider,
  deps: { state: vscode.Memento; output: vscode.OutputChannel; service: EnvironmentService },
  uri?: vscode.Uri,
): Promise<void> {
  const editor = await openBmlEditor(uri);
  if (editor === undefined) return;
  const doc = editor.document;
  if (deps.service.isUnselected(doc.uri.fsPath)) return void vscode.window.showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
  const code = doc.getText();
  const fileName = basename(doc.uri.fsPath || doc.fileName);

  const model = await pickRegenerateModel(fileName, code, deps);
  if (model === null) return;

  const metaJson = doc.uri.scheme === "file" ? readSiblingMeta(doc.uri.fsPath, deps.output) : undefined;
  let result: { rewritten: string; errors: string[] } | null = null;
  try {
    result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Regenerating ${fileName}...`, cancellable: true },
      (_progress, token) => generateWithRetry(model, fileName, code, metaJson, token),
    );
  } catch (error) {
    log(deps.output, `Regenerate code failed for ${fileName}`, error);
    void vscode.window.showErrorMessage(`Regenerate code failed: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  if (result !== null) await previewAndApply(provider, doc, fileName, result, deps.output);
}

export function registerRegenerateCode(context: vscode.ExtensionContext, output: vscode.OutputChannel, service: EnvironmentService): void {
  const provider = new RegenerateDiffProvider();
  context.subscriptions.push(
    provider,
    vscode.workspace.registerTextDocumentContentProvider(DIFF_SCHEME, provider),
    vscode.commands.registerCommand("argano.bml.regenerateCode", (uri?: vscode.Uri) => runRegenerate(provider, { state: context.globalState, output, service }, uri)),
  );
}
