// The "Review" status-bar button, next to Validate, Save and Deploy. Its tooltip shows when the script was last reviewed.

import * as vscode from "vscode";
import { describeLastReview } from "../shared/script-review-store.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { log } from "./files.ts";
import { isKeptInMemory, locateReview, readSavedReview } from "./script-review-store-io.ts";

const BASE_TOOLTIP = "Review this script with an AI model (Ctrl+Alt+R)";

/** Creates the button. Call the returned function after a review or a clear, to refresh the tooltip. */
export function registerReviewButton(context: vscode.ExtensionContext, output: vscode.OutputChannel): () => void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 96);
  item.text = "$(comment-discussion) Review";
  item.command = "argano.bml.reviewScript";

  const update = async (): Promise<void> => {
    const document = vscode.window.activeTextEditor?.document;
    if (document === undefined || document.languageId !== "bml" || !isBmlPath(document.uri.fsPath)) return item.hide();
    item.tooltip = await tooltipFor(document.uri, output);
    item.show();
  };
  const refresh = (): void => void update().catch((error) => log(output, "Could not update the Review button", error));

  refresh();
  context.subscriptions.push(item, vscode.window.onDidChangeActiveTextEditor(refresh));
  return refresh;
}

async function tooltipFor(uri: vscode.Uri, output: vscode.OutputChannel): Promise<string> {
  if (isKeptInMemory(uri)) return BASE_TOOLTIP;
  const saved = await readSavedReview(locateReview(uri.fsPath), output);
  return saved.entry === null ? BASE_TOOLTIP : `${BASE_TOOLTIP}\n${describeLastReview(saved.entry)}`;
}
