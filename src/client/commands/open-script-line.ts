// Shows an open script at one line. The hover on a variable links here for the place of its first value or its loop.

import * as vscode from "vscode";
import type { ScriptLineArg } from "../../shared/features/hover-commands.ts";
import { normalizePath } from "../../shared/pathing.ts";
import { log } from "../files.ts";

/** The argument comes from a link, so it only finds a script that is open already: the one with the hover. */
function openScript(path: unknown): vscode.TextDocument | undefined {
  if (typeof path !== "string") return undefined;
  const wanted = normalizePath(path);
  return vscode.workspace.textDocuments.find((d) => d.languageId === "bml" && (d.uri.scheme === "file" ? normalizePath(d.uri.fsPath) === wanted : d.uri.toString() === path));
}

export async function openScriptLineCommand(output: vscode.OutputChannel, arg?: Partial<ScriptLineArg>): Promise<void> {
  const document = openScript(arg?.path);
  if (document === undefined || typeof arg?.line !== "number") {
    log(output, `Refused to open a script line: ${JSON.stringify(arg)}`);
    return;
  }
  const position = new vscode.Position(Math.max(0, arg.line - 1), 0);
  const visible = vscode.window.visibleTextEditors.find((e) => e.document === document);
  await vscode.window.showTextDocument(document, { viewColumn: visible?.viewColumn, selection: new vscode.Range(position, position) });
}
