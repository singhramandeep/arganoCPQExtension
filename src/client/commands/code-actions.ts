// Quick-fix handlers and bulk refactoring commands for BML scripts (print commenter, stringbuilder conversion).

import * as vscode from "vscode";
import { commentAllPrintStatements, commentOutSpan, convertAssignToStringBuilder } from "../../shared/code-transforms.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { log, replaceTextFile } from "../files.ts";

async function applyTransformToFile(
  filePath: string,
  transform: (source: string) => string | null,
  output: vscode.OutputChannel,
): Promise<boolean> {
  try {
    const uri = vscode.Uri.file(filePath);
    const doc = await vscode.workspace.openTextDocument(uri);
    const updated = transform(doc.getText());
    if (updated === null || updated === doc.getText()) return false;
    await replaceTextFile(filePath, updated);
    return true;
  } catch (error) {
    log(output, `Could not transform ${filePath}`, error);
    void vscode.window.showErrorMessage(`Transform failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

export async function commentAllPrintsCommand(output: vscode.OutputChannel): Promise<void> {
  const active = vscode.window.activeTextEditor?.document;
  const activeIsBml = active !== undefined && active.uri.fsPath.endsWith(".bml");

  const scope = await vscode.window.showQuickPick(
    [
      ...(activeIsBml ? [{ label: "Current .bml file", scope: "current" as const }] : []),
      { label: "All .bml files in workspace", scope: "workspace" as const },
    ],
    { placeHolder: "Where should print statements be commented out?" },
  );
  if (scope === undefined) return;

  const uris =
    scope.scope === "current" && active !== undefined
      ? [active.uri]
      : await vscode.workspace.findFiles("**/*.bml", "**/node_modules/**");

  let filesChanged = 0;
  let totalCommented = 0;
  for (const uri of uris) {
    const doc = await vscode.workspace.openTextDocument(uri);
    const { text, count } = commentAllPrintStatements(doc.getText());
    if (count > 0 && text !== doc.getText()) {
      await replaceTextFile(uri.fsPath, text);
      filesChanged++;
      totalCommented += count;
    }
  }

  log(output, `Commented out ${totalCommented} print statement(s) across ${filesChanged} file(s).`);
  if (totalCommented === 0) {
    void vscode.window.showInformationMessage("No active print statements found.");
  } else {
    void vscode.window.showInformationMessage(`Commented out ${totalCommented} print statement(s) in ${filesChanged} file(s).`);
  }
}

export function registerCodeActionCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.commentPrintStatement, (path: string, start: string, end: string) =>
      applyTransformToFile(path, (src) => commentOutSpan(src, Number(start), Number(end)), output),
    ),
    vscode.commands.registerCommand(COMMANDS.convertToStringBuilder, (path: string, start: string, end: string) =>
      applyTransformToFile(path, (src) => convertAssignToStringBuilder(src, Number(start), Number(end)), output),
    ),
  );
}
