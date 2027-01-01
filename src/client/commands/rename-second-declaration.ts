// The light bulb of a Duplicate declaration that asks for a name for the second object. The editor changes and nothing is
// saved, so one undo brings the old name back.

import * as vscode from "vscode";
import { RENAME_SECOND_COMMAND, RENAME_SECOND_REQUEST } from "../../shared/duplicate-declaration-rename.ts";
import type { RenameSecondArg, RenameSecondParams } from "../../shared/duplicate-declaration-rename.ts";
import { showErrorMessage, showInputBox, showWarningMessage } from "../dialogs.ts";
import { log } from "../files.ts";
import { registerCommand } from "../register-command.ts";

interface ServerEdit {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  newText: string;
}

interface RenameSecondDeps {
  output: vscode.OutputChannel;
  /** The language client. The answer is the edits, or why the name cannot be used. */
  server: { sendRequest(method: string, params: RenameSecondParams): Promise<ServerEdit[] | string> };
}

export function registerRenameSecondDeclaration(context: vscode.ExtensionContext, { output, server }: RenameSecondDeps): void {
  const run = async ({ uri, name, start, judgedText, suggestion }: RenameSecondArg): Promise<void> => {
    const ask = (newName: string): Promise<ServerEdit[] | string> => server.sendRequest(RENAME_SECOND_REQUEST, { uri, name, start, judgedText, newName: newName.trim() });
    try {
      const newName = await showInputBox({
        title: `A name for the second '${name}'`,
        prompt: "This declaration and every later use get the new name.",
        value: suggestion,
        // The user may click in the script to decide on a name.
        ignoreFocusOut: true,
        validateInput: async (value) => {
          const answer = await ask(value);
          return typeof answer === "string" ? answer : undefined;
        },
      });
      if (newName === undefined) return;
      const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
      const { version } = document;
      const answer = await ask(newName);
      if (typeof answer === "string") return void showWarningMessage(answer);
      if (document.version !== version) return void showWarningMessage("The script has changed. Choose the quick fix again.");
      const edit = new vscode.WorkspaceEdit();
      for (const { range, newText } of answer) edit.replace(document.uri, new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character), newText);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error("VS Code refused the change");
    } catch (error) {
      log(output, `Could not rename the second '${name}'`, error);
      void showErrorMessage(`Could not rename the second '${name}'. See Output > Oracle CPQ BML Workbench for details, then try again.`);
    }
  };
  context.subscriptions.push(registerCommand(RENAME_SECOND_COMMAND, run));
}
