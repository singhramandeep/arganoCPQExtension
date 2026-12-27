// Opens a new .bml script in the editor when VS Code creates it (an AI agent's file create, New File, a pasted file).
// onDidCreateFiles fires only for creates made through VS Code, not for files this extension writes with fs
// (Download Environment Code), so a download does not open hundreds of tabs.

import * as vscode from "vscode";
import { bmlFilesToOpen } from "../shared/created-files.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { noteCreatedScript } from "./apply-download.ts";
import { log } from "./files.ts";
import type { ScriptVersions } from "./script-versions.ts";

export function registerOpenCreatedBml(context: vscode.ExtensionContext, output: vscode.OutputChannel, versions: ScriptVersions): void {
  const noteCreated = async (files: readonly vscode.Uri[]): Promise<void> => {
    for (const { scheme, fsPath } of files) {
      if (scheme === "file" && isBmlPath(fsPath)) await noteCreatedScript(fsPath, versions).catch((error: unknown) => log(output, `Could not compare the new script ${fsPath}`, error));
    }
  };
  context.subscriptions.push(
    vscode.workspace.onDidRenameFiles((event) => noteCreated(event.files.map(({ newUri }) => newUri))),
    vscode.workspace.onDidCreateFiles(async (event) => {
      const paths = event.files.filter((uri) => uri.scheme === "file").map((uri) => uri.fsPath);
      await noteCreated(event.files);
      for (const path of bmlFilesToOpen(paths)) {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
          await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
        } catch (error) {
          log(output, `Could not open the new script ${path}`, error);
        }
      }
    }),
  );
}
