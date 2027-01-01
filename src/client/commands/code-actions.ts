// Quick-fix handlers and bulk refactoring commands for BML scripts (print commenter, stringbuilder conversion).

import * as vscode from "vscode";
import { workspaceScriptOf } from "../../shared/open-workspace.ts";
import type { LineGroup } from "../../shared/line-origin.ts";
import { showErrorMessage, showQuickPick } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import {
  canConvertStringConcatAt,
  commentAllPrintStatements,
  commentOutSpan,
  commentUnusedVariables,
  convertAllStringConcats,
  convertAssignToStringBuilder,
  convertStringConcatAt,
  hasConvertibleStringConcats,
} from "../../shared/code-transforms.ts";
import { convertJsonArrayLoop } from "../../shared/json-array-loops.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { hasVerifyTagOnLine, removeVerifyTagOnLine } from "../../shared/verify-tag.ts";
import { log, replaceTextFile } from "../files.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { registerCommand } from "../register-command.ts";
import { writesAs } from "../script-writes.ts";

const CTX_CAN_CONVERT = "argano.bml.canConvertStringBuilder";
const CTX_CAN_CONVERT_ALL = "argano.bml.canConvertAllStringConcats";
const CTX_HAS_VERIFY_TAG = "argano.bml.hasVerifyTag";

function refreshMenuContext(editor: vscode.TextEditor | undefined): void {
  if (editor === undefined || editor.document.languageId !== "bml") {
    void vscode.commands.executeCommand("setContext", CTX_CAN_CONVERT, false);
    void vscode.commands.executeCommand("setContext", CTX_CAN_CONVERT_ALL, false);
    void vscode.commands.executeCommand("setContext", CTX_HAS_VERIFY_TAG, false);
    return;
  }
  const text = editor.document.getText();
  const offset = editor.document.offsetAt(editor.selection.isEmpty ? editor.selection.active : editor.selection.start);
  void vscode.commands.executeCommand("setContext", CTX_CAN_CONVERT, canConvertStringConcatAt(text, offset));
  void vscode.commands.executeCommand("setContext", CTX_CAN_CONVERT_ALL, hasConvertibleStringConcats(text));
  void vscode.commands.executeCommand("setContext", CTX_HAS_VERIFY_TAG, hasVerifyTagOnLine(text, offset));
}

/** From the quick fix (`path`, `start`) or the context menu (the cursor line of the active editor). */
async function markVariableVerifiedCommand(output: vscode.OutputChannel, path?: string, start?: string): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (path !== undefined && start !== undefined) {
    await applyTransformToFile(path, (src) => removeVerifyTagOnLine(src, Number(start)), output);
    return;
  }
  if (editor === undefined || editor.document.languageId !== "bml") return;
  const updated = removeVerifyTagOnLine(editor.document.getText(), editor.document.offsetAt(editor.selection.active));
  if (updated === null) return;
  await replaceActiveBml(editor, updated);
  refreshMenuContext(editor);
}

export async function replaceActiveBml(editor: vscode.TextEditor, updated: string, group: LineGroup = "typed"): Promise<void> {
  const full = new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(editor.document.getText().length));
  await writesAs(editor.document.uri.fsPath, group, async () => editor.edit((edit) => edit.replace(full, updated)));
}

export async function convertSelectionToStringBuilderCommand(output: vscode.OutputChannel): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined || editor.document.languageId !== "bml") return;
  const text = editor.document.getText();
  const offset = editor.document.offsetAt(editor.selection.isEmpty ? editor.selection.active : editor.selection.start);
  const updated = convertStringConcatAt(text, offset);
  if (updated === null || updated === text) {
    refreshMenuContext(editor);
    return;
  }
  await replaceActiveBml(editor, updated);
  log(output, `Converted string concatenation to stringbuilder in ${editor.document.uri.fsPath}`);
  refreshMenuContext(editor);
}

export async function openBmlEditor(uri?: vscode.Uri): Promise<vscode.TextEditor | undefined> {
  if (uri !== undefined) {
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.languageId !== "bml" && !isBmlPath(uri.fsPath)) return undefined;
    return vscode.window.showTextDocument(doc);
  }
  const editor = vscode.window.activeTextEditor;
  return editor !== undefined && editor.document.languageId === "bml" ? editor : undefined;
}

export async function convertAllStringConcatsCommand(output: vscode.OutputChannel, uri?: vscode.Uri): Promise<void> {
  const editor = await openBmlEditor(uri);
  if (editor === undefined) return;
  const { text, count } = convertAllStringConcats(editor.document.getText());
  if (count === 0 || text === editor.document.getText()) {
    void vscode.window.showInformationMessage("No convertible string concatenations found.");
    refreshMenuContext(editor);
    return;
  }
  await replaceActiveBml(editor, text);
  log(output, `Converted ${count} string concatenation(s) to stringbuilder in ${editor.document.uri.fsPath}`);
  void vscode.window.showInformationMessage(`Converted ${count} string concatenation(s) to stringbuilder.`);
  refreshMenuContext(editor);
}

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
    void showErrorMessage(`Transform failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

async function commentPrintsInEditor(editor: vscode.TextEditor, output: vscode.OutputChannel): Promise<void> {
  const { text, count } = commentAllPrintStatements(editor.document.getText());
  if (count === 0 || text === editor.document.getText()) {
    void vscode.window.showInformationMessage("No active print statements found.");
    return;
  }
  await replaceActiveBml(editor, text);
  log(output, `Commented out ${count} print statement(s) in ${editor.document.uri.fsPath}`);
  void vscode.window.showInformationMessage(`Commented out ${count} print statement(s).`);
  refreshMenuContext(editor);
}

async function commentPrintsInUris(uris: readonly vscode.Uri[], output: vscode.OutputChannel): Promise<void> {
  let filesChanged = 0;
  let totalCommented = 0;
  for (const targetUri of uris) {
    const doc = await vscode.workspace.openTextDocument(targetUri);
    const { text, count } = commentAllPrintStatements(doc.getText());
    if (count > 0 && text !== doc.getText()) {
      await replaceTextFile(targetUri.fsPath, text);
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

export async function commentUnusedVariablesCommand(output: vscode.OutputChannel, uri?: vscode.Uri): Promise<void> {
  const editor = await openBmlEditor(uri);
  if (editor === undefined) return;
  const { text, count, skippedCalls } = commentUnusedVariables(editor.document.getText());
  const skipNote = skippedCalls > 0 ? ` (${skippedCalls} skipped because they call a function)` : "";
  if (count === 0 || text === editor.document.getText()) {
    void vscode.window.showInformationMessage(skippedCalls > 0 ? `No safe unused variables to comment out${skipNote}.` : "No unused variables found.");
    return;
  }
  await replaceActiveBml(editor, text);
  log(output, `Commented out ${count} unused variable(s) in ${editor.document.uri.fsPath}${skipNote}`);
  void vscode.window.showInformationMessage(`Commented out ${count} unused variable(s)${skipNote}.`);
  refreshMenuContext(editor);
}

export async function commentAllPrintsCommand(service: EnvironmentService, output: vscode.OutputChannel, uri?: vscode.Uri): Promise<void> {
  if (uri !== undefined) {
    const editor = await openBmlEditor(uri);
    if (editor !== undefined) await commentPrintsInEditor(editor, output);
    return;
  }
  const active = vscode.window.activeTextEditor?.document;
  const activeIsBml = active !== undefined && isBmlPath(active.uri.fsPath);

  const scope = await showQuickPick(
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
      : (await vscode.workspace.findFiles("**/*.bml", "**/node_modules/**")).filter((file) => !service.isUnselected(file.fsPath) && workspaceScriptOf(file.fsPath) === null);
  await commentPrintsInUris(uris, output);
}

export function registerCodeActionCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  refreshMenuContext(vscode.window.activeTextEditor);
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => refreshMenuContext(editor)),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      if (event.textEditor === vscode.window.activeTextEditor) refreshMenuContext(event.textEditor);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      const active = vscode.window.activeTextEditor;
      if (active !== undefined && event.document === active.document) refreshMenuContext(active);
    }),
    registerCommand(COMMANDS.commentPrintStatement, (path: string, start: string, end: string) =>
      applyTransformToFile(path, (src) => commentOutSpan(src, Number(start), Number(end)), output),
    ),
    registerCommand(COMMANDS.convertToStringBuilder, (path: string, start: string, end: string) =>
      applyTransformToFile(path, (src) => convertAssignToStringBuilder(src, Number(start), Number(end)) ?? convertStringConcatAt(src, Number(start)), output),
    ),
    registerCommand(COMMANDS.convertJsonArrayLoop, (path: string, start: string, itemType: string) =>
      applyTransformToFile(path, (src) => convertJsonArrayLoop(src, Number(start), itemType), output),
    ),
    registerCommand(COMMANDS.convertSelectionToStringBuilder, () => convertSelectionToStringBuilderCommand(output)),
    registerCommand(COMMANDS.convertAllStringConcats, (uri?: vscode.Uri) => convertAllStringConcatsCommand(output, uri)),
    registerCommand(COMMANDS.markVariableVerified, (path?: string, start?: string) => markVariableVerifiedCommand(output, path, start)),
  );
}
