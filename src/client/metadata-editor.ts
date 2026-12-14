// Opens `-meta.json` files in the metadata form. "Reopen Editor With..." still offers the plain JSON editor.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseMeta, serializeMeta } from "../shared/meta.ts";
import { classifyScriptFile } from "../shared/pathing.ts";
import { log } from "./files.ts";
import { metadataErrorHtml, metadataFormHtml } from "./webviews/metadata-html.ts";

export const METADATA_EDITOR_VIEW_TYPE = "argano.bml.metadataEditor";

function render(document: vscode.TextDocument, webview: vscode.Webview): string {
  const nonce = randomBytes(16).toString("hex");
  const { meta, errors } = parseMeta(document.getText());
  if (meta === null) return metadataErrorHtml({ errors, nonce, cspSource: webview.cspSource });
  const kind = classifyScriptFile(document.uri.fsPath)?.location.kind ?? "util";
  return metadataFormHtml({ meta, kind, nonce, cspSource: webview.cspSource });
}

async function save(document: vscode.TextDocument, raw: unknown, output: vscode.OutputChannel): Promise<void> {
  const checked = parseMeta(JSON.stringify(raw));
  if (checked.meta === null) {
    void vscode.window.showErrorMessage(`Not saved: ${checked.errors[0]}`);
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), serializeMeta(checked.meta));
  if (!(await vscode.workspace.applyEdit(edit)) || !(await document.save())) {
    log(output, `Could not save ${document.uri.fsPath}`);
    void vscode.window.showErrorMessage("Could not save the metadata file.");
  }
}

class MetadataEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly output: vscode.OutputChannel;

  constructor(output: vscode.OutputChannel) {
    this.output = output;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    panel.webview.options = { enableScripts: true };
    panel.webview.html = render(document, panel.webview);
    const changes = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() === document.uri.toString()) panel.webview.html = render(document, panel.webview);
    });
    panel.onDidDispose(() => changes.dispose());
    panel.webview.onDidReceiveMessage(async (message: { type?: string; meta?: unknown }) => {
      try {
        if (message.type === "save") await save(document, message.meta, this.output);
        if (message.type === "openText") await vscode.commands.executeCommand("vscode.openWith", document.uri, "default");
      } catch (error) {
        log(this.output, `Metadata editor action '${message.type}' failed for ${document.uri.fsPath}`, error);
        void vscode.window.showErrorMessage(`Metadata editor: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  }
}

export function registerMetadataEditor(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  context.subscriptions.push(vscode.window.registerCustomEditorProvider(METADATA_EDITOR_VIEW_TYPE, new MetadataEditorProvider(output)));
}
