// Tells the language server which .bml file is being edited, so workspace symbol search ranks its environment first.

import * as vscode from "vscode";
import { State } from "vscode-languageclient/node";
import type { LanguageClient } from "vscode-languageclient/node";
import { ACTIVE_EDITOR_NOTIFICATION, activeBmlPathOf } from "../shared/features/workspace-symbols.ts";
import { log } from "./files.ts";

export function registerActiveEditorSync(context: vscode.ExtensionContext, languageClient: LanguageClient, output: vscode.LogOutputChannel): void {
  const send = (editor: vscode.TextEditor | undefined): void => {
    if (!languageClient.isRunning()) return;
    languageClient
      .sendNotification(ACTIVE_EDITOR_NOTIFICATION, { path: activeBmlPathOf(editor?.document.uri.fsPath) })
      .catch((error: unknown) => log(output, "Could not tell the language server which file is active", error));
  };
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(send),
    languageClient.onDidChangeState((event) => {
      if (event.newState === State.Running) send(vscode.window.activeTextEditor);
    }),
  );
}
