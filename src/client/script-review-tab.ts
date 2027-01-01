// The Review tab of the Script panel: the review of each script, and its buttons (Show diff, Apply, Copy, Review again).
// Apply never saves and never runs on its own: it replaces the editor text as one undoable edit, after re-checking the script.

import { basename } from "node:path";
import * as vscode from "vscode";
import { isAllCodePath } from "../shared/all-code.ts";
import { normalizePath } from "../shared/pathing.ts";
import { markApplied, reviewState } from "../shared/script-review-store.ts";
import type { StoredReview } from "../shared/script-review-store.ts";
import { applyDecision, reviewToMarkdown } from "../shared/script-review-view.ts";
import { readLiveOrDiskText } from "./commands/validate.ts";
import { withLogLine } from "./author.ts";
import { showWarningMessage } from "./dialogs.ts";
import { writeSavedReview } from "./script-review-store-io.ts";
import { writesAs } from "./script-writes.ts";
import { reviewHtml } from "./webviews/script-review-html.ts";
import type { RewriteStatus } from "./webviews/script-review-html.ts";

const DIFF_SCHEME = "argano-bml-review";
const UNCHECKED_CONFIRM = "The CPQ server could not check this rewrite, and the same behaviour is not proven. Apply it anyway? You can undo it with Ctrl+Z.";

export interface HeldReview {
  entry: StoredReview;
  saveNote: string | null;
  rewriteStatus: RewriteStatus;
}

/** A script of All Code, or a search result in memory. */
const isReadOnly = (uri: vscode.Uri): boolean => uri.scheme !== "file" || isAllCodePath(uri.fsPath);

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

export interface ReviewTabCallbacks {
  reviewAgain: (uri: vscode.Uri) => Promise<void>;
  retryRewrite: (uri: vscode.Uri, entry: StoredReview) => Promise<void>;
  cancelRewrite: (uri: vscode.Uri) => void;
  /** The review that is saved on disk, for a script whose review was not shown yet. */
  saved: (uri: vscode.Uri) => Promise<HeldReview | null>;
}

export class ScriptReviewTab implements vscode.Disposable {
  private readonly held = new Map<string, HeldReview>();
  private readonly content = new RewriteContent();
  private readonly registration: vscode.Disposable;
  private readonly output: vscode.OutputChannel;
  private readonly callbacks: ReviewTabCallbacks;
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  /** The review of a script changed. */
  readonly onDidChange = this.changed.event;

  constructor(output: vscode.OutputChannel, callbacks: ReviewTabCallbacks) {
    this.output = output;
    this.callbacks = callbacks;
    this.registration = vscode.workspace.registerTextDocumentContentProvider(DIFF_SCHEME, this.content);
  }

  set(uri: vscode.Uri, entry: StoredReview, saveNote: string | null, rewriteStatus: RewriteStatus = { state: "idle" }): void {
    this.held.set(uri.toString(), { entry, saveNote, rewriteStatus });
    this.changed.fire(uri);
  }

  /** After the saved reviews of an environment were deleted. */
  forget(envRoot: string): void {
    const root = `${normalizePath(envRoot)}/`;
    for (const key of [...this.held.keys()]) {
      const uri = vscode.Uri.parse(key);
      if (!normalizePath(uri.fsPath).startsWith(root)) continue;
      this.held.delete(key);
      this.changed.fire(uri);
    }
  }

  dispose(): void {
    this.registration.dispose();
    this.changed.dispose();
  }

  /** The content of the tab; null for a script without a review. */
  async html(uri: vscode.Uri): Promise<string | null> {
    const held = await this.reviewOf(uri);
    if (held === null) return null;
    return reviewHtml({ ...held, isReadOnly: isReadOnly(uri), state: reviewState(held.entry, (await readLiveOrDiskText(uri)) ?? "") });
  }

  async handle(uri: vscode.Uri, action: string): Promise<void> {
    const held = await this.reviewOf(uri);
    if (held === null) return;
    if (action === "diff") await this.showDiff(uri, held.entry);
    else if (action === "apply") await this.apply(uri, held);
    else if (action === "copy") await this.copy(uri, held.entry);
    else if (action === "again") await this.callbacks.reviewAgain(uri);
    else if (action === "retry-rewrite") await this.callbacks.retryRewrite(uri, held.entry);
    else if (action === "cancel-rewrite") this.callbacks.cancelRewrite(uri);
  }

  private async reviewOf(uri: vscode.Uri): Promise<HeldReview | null> {
    return this.held.get(uri.toString()) ?? this.callbacks.saved(uri);
  }

  private async showDiff(uri: vscode.Uri, entry: StoredReview): Promise<void> {
    const { rewrite } = entry.review;
    if (rewrite === null) return;
    const right = vscode.Uri.from({ scheme: DIFF_SCHEME, path: `/${basename(uri.fsPath)}`, query: entry.rewriteHash ?? "" });
    this.content.set(right, rewrite.code);
    await vscode.commands.executeCommand("vscode.diff", uri, right, `${basename(uri.fsPath)}: current ↔ rewrite`, { viewColumn: vscode.ViewColumn.One });
  }

  private async copy(uri: vscode.Uri, entry: StoredReview): Promise<void> {
    await vscode.env.clipboard.writeText(reviewToMarkdown(basename(uri.fsPath), entry));
    void vscode.window.showInformationMessage("Script review copied as Markdown.");
  }

  /** Re-checks the script and the rewrite, then replaces the editor text as one undoable edit. Does not save. */
  private async apply(uri: vscode.Uri, { entry }: HeldReview): Promise<void> {
    if (isReadOnly(uri)) return void showWarningMessage("This script is read-only. Choose Edit in Open Workspace in the Details tab, and review the copy.");
    const { rewrite } = entry.review;
    const text = await readLiveOrDiskText(uri);
    if (rewrite === null || text === null) return;
    const decision = applyDecision(entry, reviewState(entry, text));
    if (!decision.allowed) {
      void showWarningMessage(decision.reason ?? "There is no rewrite to apply.");
      this.changed.fire(uri);
      return;
    }
    if (decision.needsConfirm && (await showWarningMessage(UNCHECKED_CONFIRM, { modal: true }, "Apply")) !== "Apply") return;
    const code = withLogLine(rewrite.code, "Rewritten after a script review");
    await this.replaceText(uri, code);
    const applied = markApplied(entry, new Date().toISOString(), code);
    this.set(uri, applied, await writeSavedReview(uri, applied, this.output));
    void vscode.window.showInformationMessage("Rewrite applied to the editor, not saved. Run Validate and your tests before you save.");
  }

  private async replaceText(uri: vscode.Uri, code: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(uri);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), code);
    if (!(await writesAs(uri.fsPath, "ai", async () => vscode.workspace.applyEdit(edit)))) throw new Error(`Could not edit ${uri.fsPath}`);
  }
}
