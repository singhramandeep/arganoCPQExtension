// File helpers over the VS Code API, so unsaved editor content is respected and edits can be undone.

import * as vscode from "vscode";
import { writesAs } from "./script-writes.ts";

export function log(channel: vscode.OutputChannel, message: string, error?: unknown): void {
  const detail = error === undefined ? "" : `: ${error instanceof Error ? error.message : String(error)}`;
  channel.appendLine(`${message}${detail}`);
}

export async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export async function writeTextFile(path: string, text: string): Promise<void> {
  const uri = vscode.Uri.file(path);
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
}

/** Reads a file through the editor (so unsaved changes count), or null when it does not exist. */
export async function readTextFile(path: string): Promise<string | null> {
  const uri = vscode.Uri.file(path);
  if (!(await fileExists(uri))) return null;
  return (await vscode.workspace.openTextDocument(uri)).getText();
}

/** Replaces the whole content of a file as an undoable edit and saves it. */
export async function replaceTextFile(path: string, text: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
  await writesAs(path, "typed", async () => {
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`Could not edit ${path}`);
    await document.save();
  });
}

/** VS Code loads a page again, as it was last drawn, when its hidden tab is shown. Runs `draw` then, but not when only the focus changes. */
export function onShownAgain(panel: vscode.WebviewPanel, draw: () => unknown): void {
  let wasVisible = panel.visible;
  panel.onDidChangeViewState(() => {
    const isShown = panel.visible && !wasVisible;
    wasVisible = panel.visible;
    if (isShown) draw();
  });
}

export function metaPathOf(codePath: string): string {
  return codePath.replace(/\.bml$/i, "-meta.json");
}
