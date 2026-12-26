// The Script review side panel: shows a saved review and handles its buttons (line links, Show diff, Apply, Copy, Review again).
// Apply never saves and never runs on its own: it replaces the editor text as one undoable edit, after re-checking the script.

import { randomBytes } from "node:crypto";
import { basename } from "node:path";
import * as vscode from "vscode";
import { isAllCodePath } from "../shared/all-code.ts";
import type { EnvironmentPlace } from "../shared/environments.ts";
import { markApplied, reviewState } from "../shared/script-review-store.ts";
import type { StoredReview } from "../shared/script-review-store.ts";
import { applyDecision, reviewToMarkdown } from "../shared/script-review-view.ts";
import { readLiveOrDiskText } from "./commands/validate.ts";
import { withLogLine } from "./author.ts";
import { log } from "./files.ts";
import { locateReview, writeSavedReview } from "./script-review-store-io.ts";
import type { ReviewLocation } from "./script-review-store-io.ts";
import { renderReviewPage } from "./webviews/script-review-html.ts";
import type { RewriteStatus } from "./webviews/script-review-html.ts";

const DIFF_SCHEME = "argano-bml-review";
const UNCHECKED_CONFIRM = "The CPQ server could not check this rewrite, and the same behaviour is not proven. Apply it anyway? You can undo it with Ctrl+Z.";

interface HeldReview {
  uri: vscode.Uri;
  entry: StoredReview;
  saveNote: string | null;
  rewriteStatus: RewriteStatus;
  location: ReviewLocation | null;
  panel: vscode.WebviewPanel;
}

interface PanelMessage {
  type: string;
  line?: number;
}

/** Serves the rewritten text for the diff editor. */
class RewriteContent implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();

  set(uri: vscode.Uri, text: string): void {
    this.texts.set(uri.toString(), text);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? "";
  }
}

export interface ReviewPanelCallbacks {
  reviewAgain: (uri: vscode.Uri) => void;
  retryRewrite: (uri: vscode.Uri, entry: StoredReview) => void;
  cancelRewrite: (uri: vscode.Uri) => void;
  placeOf: (uri: vscode.Uri) => EnvironmentPlace | null;
}

export class ReviewPanels implements vscode.Disposable {
  private readonly held = new Map<string, HeldReview>();
  private readonly content = new RewriteContent();
  private readonly registration: vscode.Disposable;
  private readonly output: vscode.OutputChannel;
  private readonly callbacks: ReviewPanelCallbacks;

  constructor(output: vscode.OutputChannel, callbacks: ReviewPanelCallbacks) {
    this.output = output;
    this.callbacks = callbacks;
    this.registration = vscode.workspace.registerTextDocumentContentProvider(DIFF_SCHEME, this.content);
  }

  /** Shows (or refreshes) the review of a script in the side panel. */
  async show(uri: vscode.Uri, entry: StoredReview, saveNote: string | null, rewriteStatus: RewriteStatus = { state: "idle" }): Promise<void> {
    const existing = this.held.get(uri.toString());
    const held = existing ?? this.open(uri, entry, saveNote, rewriteStatus);
    held.entry = entry;
    held.saveNote = saveNote;
    held.rewriteStatus = rewriteStatus;
    held.panel.reveal(undefined, true);
    await this.render(held);
  }

  /** Updates the panel only if it is still open; never reopens a panel the user closed. */
  async updateIfOpen(uri: vscode.Uri, entry: StoredReview, saveNote: string | null, rewriteStatus: RewriteStatus = { state: "idle" }): Promise<void> {
    const held = this.held.get(uri.toString());
    if (held === undefined) return;
    held.entry = entry;
    held.saveNote = saveNote;
    held.rewriteStatus = rewriteStatus;
    await this.render(held);
  }

  dispose(): void {
    this.registration.dispose();
    for (const { panel } of [...this.held.values()]) panel.dispose();
  }

  private open(uri: vscode.Uri, entry: StoredReview, saveNote: string | null, rewriteStatus: RewriteStatus): HeldReview {
    const panel = vscode.window.createWebviewPanel("argano.bml.scriptReview", `Review: ${basename(uri.fsPath)}`, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true });
    const held: HeldReview = { uri, entry, saveNote, rewriteStatus, location: locateReview(uri.fsPath), panel };
    this.held.set(uri.toString(), held);
    panel.webview.onDidReceiveMessage((message: PanelMessage) => void this.handle(held, message));
    panel.onDidChangeViewState((e) => {
      if (e.webviewPanel.visible) void this.render(held);
    });
    panel.onDidDispose(() => this.held.delete(uri.toString()));
    return held;
  }

  private async render(held: HeldReview): Promise<void> {
    const text = (await readLiveOrDiskText(held.uri)) ?? "";
    held.panel.webview.html = renderReviewPage({
      scriptName: basename(held.uri.fsPath),
      place: this.callbacks.placeOf(held.uri),
      entry: held.entry,
      state: reviewState(held.entry, text),
      saveNote: held.saveNote,
      rewriteStatus: held.rewriteStatus,
      nonce: randomBytes(16).toString("hex"),
      cspSource: held.panel.webview.cspSource,
    });
  }

  private async handle(held: HeldReview, message: PanelMessage): Promise<void> {
    try {
      if (message.type === "goto" && typeof message.line === "number") await this.goTo(held.uri, message.line);
      else if (message.type === "diff") await this.showDiff(held);
      else if (message.type === "apply") await this.apply(held);
      else if (message.type === "copy") await this.copy(held);
      else if (message.type === "again") this.callbacks.reviewAgain(held.uri);
      else if (message.type === "retry-rewrite") this.callbacks.retryRewrite(held.uri, held.entry);
      else if (message.type === "cancel-rewrite") this.callbacks.cancelRewrite(held.uri);
    } catch (error) {
      log(this.output, `Script review panel action "${message.type}" failed`, error);
      void vscode.window.showErrorMessage(`Script review: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async goTo(uri: vscode.Uri, line: number): Promise<void> {
    const position = new vscode.Position(Math.max(0, line - 1), 0);
    await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(position, position) });
  }

  private async showDiff(held: HeldReview): Promise<void> {
    const rewrite = held.entry.review.rewrite;
    if (rewrite === null) return;
    const right = vscode.Uri.from({ scheme: DIFF_SCHEME, path: `/${basename(held.uri.fsPath)}`, query: held.entry.rewriteHash ?? "" });
    this.content.set(right, rewrite.code);
    await vscode.commands.executeCommand("vscode.diff", held.uri, right, `${basename(held.uri.fsPath)}: current ↔ rewrite`, { viewColumn: vscode.ViewColumn.One });
  }

  private async copy(held: HeldReview): Promise<void> {
    await vscode.env.clipboard.writeText(reviewToMarkdown(basename(held.uri.fsPath), held.entry));
    void vscode.window.showInformationMessage("Script review copied as Markdown.");
  }

  /** Re-checks the script and the rewrite, then replaces the editor text as one undoable edit. Does not save. */
  private async apply(held: HeldReview): Promise<void> {
    if (isAllCodePath(held.uri.fsPath)) return void vscode.window.showWarningMessage("This script is read-only. Choose Edit in Open Workspace in the panel, and review the copy.");
    const rewrite = held.entry.review.rewrite;
    const text = await readLiveOrDiskText(held.uri);
    if (rewrite === null || text === null) return;
    const decision = applyDecision(held.entry, reviewState(held.entry, text));
    if (!decision.allowed) {
      void vscode.window.showWarningMessage(decision.reason ?? "There is no rewrite to apply.");
      await this.render(held);
      return;
    }
    if (decision.needsConfirm && (await vscode.window.showWarningMessage(UNCHECKED_CONFIRM, { modal: true }, "Apply")) !== "Apply") return;
    const code = withLogLine(rewrite.code, "Rewritten after a script review");
    await this.replaceText(held.uri, code);
    held.entry = markApplied(held.entry, new Date().toISOString(), code);
    held.saveNote = await writeSavedReview(held.location, held.entry, this.output);
    await this.render(held);
    void vscode.window.showInformationMessage("Rewrite applied to the editor, not saved. Run Validate and your tests before you save.");
  }

  private async replaceText(uri: vscode.Uri, code: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(uri);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), code);
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`Could not edit ${uri.fsPath}`);
  }
}
