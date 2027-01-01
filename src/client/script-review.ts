// "BML: Review Script": asks an AI model to review the open .bml file against the bundled BML guidance, checks the rewrite it
// proposes (local rules, then the CPQ server when it can), saves the result in the environment's metadata folder and shows it.
// The code goes to a model only after the picker, or when argano.bml.ai.scriptReview is "always" (a user-level setting).

import { basename } from "node:path";
import * as vscode from "vscode";
import { normalizeMaxValidateRetries } from "../shared/ai-knowledge.ts";
import type { Catalog } from "../shared/catalog.ts";
import { normalizeInlineCommentEveryLines } from "../shared/inline-comments.ts";
import { countLines, librarySummaryMode } from "../shared/library-directory.ts";
import { readDiagnosticOptions } from "../shared/options.ts";
import { sizeMetrics } from "../shared/script-review.ts";
import type { ScriptReview } from "../shared/script-review.ts";
import { checkRewrite } from "../shared/script-review-checks.ts";
import { buildFindingsPrompt, buildReviewPrompt, buildRewritePrompt, estimateTokens } from "../shared/script-review-prompt.ts";
import { hashText } from "../shared/script-review-store.ts";
import type { StoredReview } from "../shared/script-review-store.ts";
import { reviewConsentText } from "../shared/script-review-view.ts";
import { loadCatalog } from "./ai-setup.ts";
import { readLiveOrDiskText, resolveTargetUri } from "./commands/validate.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log, metaPathOf } from "./files.ts";
import { withElapsed } from "./progress.ts";
import { chooseModel } from "./lm-models.ts";
import type { LmChatModel, NoModelReason } from "./lm-models.ts";
import { tellRefusal } from "./access-gate.ts";
import { registerCommand } from "./register-command.ts";
import { compileRewrite, compileTargetFor } from "./script-review-compile.ts";
import { loadReviewKnowledge, requestFindings, requestRewrite } from "./script-review-model.ts";
import type { ReviewKnowledge, ReviewRequest } from "./script-review-model.ts";
import { registerReviewButton } from "./script-review-button.ts";
import { openPanelTab, panelTabReady } from "./panel-link.ts";
import { ScriptReviewTab } from "./script-review-tab.ts";
import type { HeldReview } from "./script-review-tab.ts";
import { clearSavedReviews, isKeptInMemory, locateReview, readSavedReview, writeSavedReview } from "./script-review-store-io.ts";

export const SCRIPT_REVIEW_SETTING = "ai.scriptReview";
export const SCRIPT_REVIEW_MODEL_KEY = "argano.bml.scriptReviewModelId";
const MAX_DIAGNOSTICS = 50;

interface ReviewInput {
  code: string;
  meta: string | null;
}

export interface ReviewerDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  resourcesPath: string;
  state: vscode.Memento;
}

export class ScriptReviewer implements vscode.Disposable {
  private readonly deps: ReviewerDeps;
  /** What the Script panel shows. */
  readonly tab: ScriptReviewTab;
  private readonly onChange: () => void;
  private readonly busy = new Set<string>();
  private readonly rewriteCancels = new Map<string, vscode.CancellationTokenSource>();
  private catalog: Catalog | null = null;

  constructor(deps: ReviewerDeps, onChange: () => void) {
    this.deps = deps;
    this.onChange = onChange;
    this.tab = new ScriptReviewTab(deps.output, {
      reviewAgain: (uri) => this.review(uri),
      retryRewrite: (uri, entry) => this.retryRewrite(uri, entry),
      cancelRewrite: (uri) => this.cancelRewrite(uri.fsPath),
      saved: (uri) => this.savedReview(uri),
    });
  }

  dispose(): void {
    for (const cts of this.rewriteCancels.values()) cts.dispose();
    this.rewriteCancels.clear();
    this.tab.dispose();
  }

  private cancelRewrite(fsPath: string): void {
    const cts = this.rewriteCancels.get(fsPath);
    if (cts !== undefined) cts.cancel();
  }

  /** The command: review the open (or given) .bml file. Runs only on this call, never in the background. */
  async review(targetArg?: vscode.Uri): Promise<void> {
    const uri = resolveTargetUri(targetArg);
    if (uri === null) return void showWarningMessage("Open a .bml file to review.");
    if (this.deps.service.isUnselected(uri.fsPath)) return void showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
    if (this.busy.has(uri.fsPath)) return void vscode.window.showInformationMessage("This script is already being reviewed.");
    this.cancelRewrite(uri.fsPath);
    this.busy.add(uri.fsPath);
    try {
      await this.runReview(uri);
    } catch (error) {
      log(this.deps.output, `Script review of ${uri.fsPath} failed`, error);
      void showErrorMessage(`Script review failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.busy.delete(uri.fsPath);
      this.onChange();
    }
  }

  /** The command: show the saved review of the open script, without calling a model. */
  async showLast(targetArg?: vscode.Uri): Promise<void> {
    const uri = resolveTargetUri(targetArg);
    if (uri === null) return void showWarningMessage("Open a .bml file to see its last review.");
    if (isKeptInMemory(uri)) return void vscode.window.showInformationMessage("Reviews of search results are not saved. Run BML: Review Script again.");
    const location = locateReview(uri.fsPath);
    if (location === null) return void vscode.window.showInformationMessage("Reviews are saved per environment, and this script is not inside an environment folder.");
    const saved = await readSavedReview(location, this.deps.output);
    if (saved.problem !== null) return void showWarningMessage(`Saved reviews could not be read: ${saved.problem}`);
    if (saved.entry === null) return void vscode.window.showInformationMessage("This script has no saved review yet. Run BML: Review Script.");
    await openPanelTab(uri, "review");
  }

  /** The review on disk. A problem with the file is told only to a user who asks for the review. */
  private async savedReview(uri: vscode.Uri): Promise<HeldReview | null> {
    if (isKeptInMemory(uri)) return null;
    const location = locateReview(uri.fsPath);
    const { entry } = location === null ? { entry: null } : await readSavedReview(location, this.deps.output);
    if (entry === null) return null;
    return { entry, saveNote: null, rewriteStatus: this.rewriteCancels.has(uri.fsPath) ? { state: "generating", message: "Generating rewrite in the background..." } : { state: "idle" } };
  }

  /** The command: delete every saved review of the active script's environment, after asking. */
  async clearSaved(): Promise<void> {
    const uri = resolveTargetUri();
    const location = uri === null ? null : locateReview(uri.fsPath);
    if (location === null) return void vscode.window.showInformationMessage("Open a script inside an environment folder to clear that environment's saved reviews.");
    const answer = await showWarningMessage(`Delete all saved Script reviews of ${location.envRoot}?`, { modal: true }, "Delete");
    if (answer !== "Delete") return;
    const cleared = await clearSavedReviews(location.envRoot, this.deps.output);
    if (cleared) this.tab.forget(location.envRoot);
    void (cleared ? vscode.window.showInformationMessage("Saved Script reviews deleted.") : showWarningMessage("The saved reviews file could not be changed. See the Oracle CPQ BML Workbench output."));
    this.onChange();
  }

  private async runReview(uri: vscode.Uri): Promise<void> {
    const input = await this.readInput(uri);
    if (input === null) return;
    const knowledge = loadReviewKnowledge(this.deps.resourcesPath, input.code);
    const promptInput = { ...knowledge, ...input, diagnostics: localDiagnostics(uri), inlineCommentEveryLines: inlineCommentEveryLines() };
    const findingsPrompt = buildFindingsPrompt(promptInput);
    const model = await this.pickModel(uri, input.code, findingsPrompt, buildReviewPrompt(promptInput));
    if (model === null) return;
    const findings = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Reviewing ${basename(uri.fsPath)}...`, cancellable: true },
      (_progress, token) => requestFindings(model, findingsPrompt, token, this.deps.output),
    );
    if (!findings.ok) return this.reportBadReply(findings);
    const entry = this.baseEntry(input.code, findings.review, model);
    const note = await writeSavedReview(uri, entry, this.deps.output);
    const hasNegatives = findings.review.negatives.length > 0;
    this.tab.set(uri, entry, note, hasNegatives ? { state: "generating", message: "Generating rewrite in the background..." } : { state: "idle" });
    await panelTabReady(uri, "review", `The review of ${basename(uri.fsPath)} is ready.`);
    if (hasNegatives) void this.runRewriteInBackground(uri, input, knowledge, entry, model);
  }

  private async retryRewrite(uri: vscode.Uri, entry: StoredReview): Promise<void> {
    if (this.rewriteCancels.has(uri.fsPath) || this.busy.has(uri.fsPath)) return;
    try {
      const input = await this.readInput(uri);
      if (input === null) return;
      const knowledge = loadReviewKnowledge(this.deps.resourcesPath, input.code);
      const prompt = buildRewritePrompt({ topics: knowledge.topics, ...input, negatives: entry.review.negatives, inlineCommentEveryLines: inlineCommentEveryLines() });
      const model = await this.pickModel(uri, input.code, prompt, prompt);
      if (model === null) return;
      this.tab.set(uri, entry, null, { state: "generating", message: "Generating rewrite in the background..." });
      void this.runRewriteInBackground(uri, input, knowledge, entry, model);
    } catch (error) {
      log(this.deps.output, `Script review rewrite retry of ${uri.fsPath} failed`, error);
      void showErrorMessage(`Script review rewrite failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async runRewriteInBackground(uri: vscode.Uri, input: ReviewInput, knowledge: ReviewKnowledge, entry: StoredReview, model: LmChatModel): Promise<void> {
    const cts = new vscode.CancellationTokenSource();
    this.rewriteCancels.set(uri.fsPath, cts);
    const isActive = (): boolean => this.rewriteCancels.get(uri.fsPath) === cts && !this.busy.has(uri.fsPath);
    try {
      await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Generating rewrite for ${basename(uri.fsPath)}...`, cancellable: true }, async (progress, token) => {
        const sub = token.onCancellationRequested(() => cts.cancel());
        try {
          await this.executeRewrite(uri, input, knowledge, entry, model, progress, cts.token, isActive);
        } finally {
          sub.dispose();
        }
      });
    } catch (error) {
      if (cts.token.isCancellationRequested) {
        if (isActive()) this.tab.set(uri, entry, null, { state: "cancelled" });
      } else {
        const msg = error instanceof Error ? error.message : String(error);
        log(this.deps.output, `Script review rewrite of ${uri.fsPath} failed`, error);
        if (isActive()) this.tab.set(uri, entry, null, { state: "failed", error: msg });
      }
    } finally {
      if (this.rewriteCancels.get(uri.fsPath) === cts) this.rewriteCancels.delete(uri.fsPath);
      cts.dispose();
      this.onChange();
    }
  }

  private async executeRewrite(
    uri: vscode.Uri,
    input: ReviewInput,
    knowledge: ReviewKnowledge,
    entry: StoredReview,
    model: LmChatModel,
    progress: vscode.Progress<{ message?: string }>,
    token: vscode.CancellationToken,
    isActive: () => boolean,
  ): Promise<void> {
    const prompt = buildRewritePrompt({ topics: knowledge.topics, ...input, negatives: entry.review.negatives, inlineCommentEveryLines: inlineCommentEveryLines() });
    const reply = await requestRewrite(model, prompt, token, this.deps.output);
    if (token.isCancellationRequested) {
      if (isActive()) this.tab.set(uri, entry, null, { state: "cancelled" });
      return;
    }
    if (!reply.ok) {
      log(this.deps.output, `Script review rewrite: reply could not be used (${reply.error}). Raw reply:\n${reply.raw}`);
      if (isActive()) this.tab.set(uri, entry, null, { state: "failed", error: reply.error });
      return;
    }
    progress.report({ message: "Checking the rewrite..." });
    const completed = await this.completeEntry(uri, input, { ...entry.review, rewrite: reply.rewrite }, model, token, entry.codeHash);
    if (token.isCancellationRequested) {
      if (isActive()) this.tab.set(uri, entry, null, { state: "cancelled" });
      return;
    }
    const note = await writeSavedReview(uri, completed, this.deps.output);
    if (!isActive()) return;
    this.tab.set(uri, completed, note, { state: "idle" });
    await panelTabReady(uri, "review", `The rewrite of ${basename(uri.fsPath)} is ready.`);
  }

  private baseEntry(code: string, review: ScriptReview, model: LmChatModel): StoredReview {
    return { reviewedAt: new Date().toISOString(), model: { name: model.name, vendor: model.vendor }, codeHash: hashText(code), review, size: null, rewriteHash: null, checks: null, compile: null, appliedAt: null };
  }

  private async readInput(uri: vscode.Uri): Promise<ReviewInput | null> {
    const code = await readLiveOrDiskText(uri);
    if (code === null || code.trim() === "") {
      void showWarningMessage("The script is empty, so there is nothing to review.");
      return null;
    }
    return { code, meta: await readLiveOrDiskText(metaPathOf(uri.fsPath)) };
  }

  /** Picks the model, or null (after saying why) when nothing may be sent or the script does not fit. */
  private async pickModel(uri: vscode.Uri, code: string, prompt: string, fallbackCopyPrompt: string): Promise<LmChatModel | null> {
    const tokens = estimateTokens(prompt);
    const choice = await chooseModel({
      mode: librarySummaryMode(vscode.workspace.getConfiguration("argano.bml").inspect<string>(SCRIPT_REVIEW_SETTING)?.globalValue),
      subject: `Script review of ${basename(uri.fsPath)}`,
      fallback: "nothing was sent",
      consentTitle: reviewConsentText(basename(uri.fsPath), countLines(code), code.length, tokens),
      settingName: SCRIPT_REVIEW_SETTING,
      declineLabel: "Do not review",
      declineDetail: "Nothing is sent.",
      lastModelKey: SCRIPT_REVIEW_MODEL_KEY,
      state: this.deps.state,
      output: this.deps.output,
    });
    if (choice.model === null) {
      await this.explainNoModel(choice.reason, fallbackCopyPrompt);
      return null;
    }
    const limit = choice.model.maxInputTokens;
    if (limit !== undefined && tokens > limit) {
      void showErrorMessage(`This script needs about ${tokens.toLocaleString("en-US")} tokens, more than ${choice.model.name} accepts (${limit.toLocaleString("en-US")}). Pick a model with a larger context; nothing was sent.`);
      return null;
    }
    return choice.model;
  }

  private async explainNoModel(reason: NoModelReason, prompt: string): Promise<void> {
    if (typeof reason === "object") tellRefusal(reason);
    else if (reason === "never") {
      const open = await vscode.window.showInformationMessage(`Script review is turned off (argano.bml.${SCRIPT_REVIEW_SETTING} is "never").`, "Open Setting");
      if (open === "Open Setting") void vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${SCRIPT_REVIEW_SETTING}`);
    } else if (reason === "no-models") {
      const copy = await vscode.window.showInformationMessage("No AI model is available in this editor. You can copy the review prompt and use it in any AI chat.", "Copy review prompt");
      if (copy === "Copy review prompt") await vscode.env.clipboard.writeText(prompt);
    }
  }

  private reportBadReply(reply: Extract<ReviewRequest, { ok: false }>): void {
    log(this.deps.output, `Script review: the model's reply could not be used (${reply.error}). Raw reply:\n${reply.raw}`);
    void showErrorMessage(`The model's reply could not be used: ${reply.error} The raw reply is in the Oracle CPQ BML Workbench output.`);
  }

  /** Adds the checks of the rewrite (CPQ server, then local rules) and the size comparison to a review. */
  private async completeEntry(uri: vscode.Uri, input: ReviewInput, review: ScriptReview, model: LmChatModel, token: vscode.CancellationToken, codeHash?: string): Promise<StoredReview> {
    const base = { ...this.baseEntry(input.code, review, model), ...(codeHash === undefined ? {} : { codeHash }) };
    if (review.rewrite === null) return base;
    const compiled = await compileRewrite({
      lookup: await compileTargetFor(this.deps.service, uri.fsPath),
      code: review.rewrite.code,
      metaText: input.meta,
      maxRetries: normalizeMaxValidateRetries(vscode.workspace.getConfiguration("argano.bml").get("ai.maxValidateRetries")),
      inlineCommentEveryLines: inlineCommentEveryLines(),
      model,
      token,
      output: this.deps.output,
    });
    const options = readDiagnosticOptions(vscode.workspace.getConfiguration("argano.bml").get("diagnostics"));
    this.catalog ??= loadCatalog(this.deps.resourcesPath);
    const checks = checkRewrite({ path: uri.fsPath, original: input.code, rewrite: compiled.code, meta: input.meta, catalog: this.catalog, options });
    return { ...base, review: { ...review, rewrite: { ...review.rewrite, code: compiled.code } }, size: sizeMetrics(input.code, compiled.code), rewriteHash: hashText(compiled.code), checks, compile: compiled.compile };
  }
}

function inlineCommentEveryLines(): number {
  return normalizeInlineCommentEveryLines(vscode.workspace.getConfiguration("argano.bml").get("ai.inlineCommentEveryLines"));
}

/** What the editor's own rules already report, so the model does not repeat it. */
export function localDiagnostics(uri: vscode.Uri): { line: number; message: string }[] {
  return vscode.languages
    .getDiagnostics(uri)
    .filter((d) => d.source !== "CPQ Server Validate")
    .slice(0, MAX_DIAGNOSTICS)
    .map((d) => ({ line: d.range.start.line + 1, message: d.message }));
}

/** Registers the Review button and the three Script review commands. Returns what the Review tab shows. */
export function registerScriptReview(context: vscode.ExtensionContext, service: EnvironmentService, output: vscode.OutputChannel): ScriptReviewTab {
  let refreshButton = (): void => {};
  const reviewer = new ScriptReviewer({ service, output, resourcesPath: context.asAbsolutePath("resources"), state: context.globalState }, () => refreshButton());
  refreshButton = registerReviewButton(context, output);
  context.subscriptions.push(
    reviewer,
    registerCommand("argano.bml.reviewScript", (uri?: vscode.Uri) => reviewer.review(uri)),
    registerCommand("argano.bml.showLastReview", (uri?: vscode.Uri) => reviewer.showLast(uri)),
    registerCommand("argano.bml.clearSavedReviews", () => reviewer.clearSaved()),
  );
  return reviewer.tab;
}