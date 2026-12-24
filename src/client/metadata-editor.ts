// Opens `-meta.json` files in the metadata form. "Reopen Editor With..." still offers the plain JSON editor.

import { basename } from "node:path";
import * as vscode from "vscode";
import { isScriptFileOf, scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { buildMetadataView, handleMetadataFormMessage } from "./metadata-form.ts";
import { MetadataFormPresenter } from "./webviews/metadata-presenter.ts";
import { isMetaPath } from "../shared/file-kinds.ts";

export const METADATA_EDITOR_VIEW_TYPE = "argano.bml.metadataEditor";

/** A `-meta.json` outside a library folder is shown as a util script's metadata. */
function targetOf(document: vscode.TextDocument): ScriptTarget {
  const path = document.uri.fsPath;
  return scriptTargetOf(path) ?? { codePath: path.replace(/-meta\.json$/i, ".bml"), kind: "util", process: null, varName: basename(path, "-meta.json") };
}

class MetadataEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly output: vscode.OutputChannel;
  private readonly service: EnvironmentService;

  constructor(output: vscode.OutputChannel, service: EnvironmentService) {
    this.output = output;
    this.service = service;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const target = targetOf(document);
    const presenter = new MetadataFormPresenter();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const render = async (): Promise<void> => {
      try {
        await presenter.present(panel.webview, target.codePath, await buildMetadataView(target, panel.webview, this.output, this.service));
      } catch (error) {
        log(this.output, `Could not show the metadata form for ${document.uri.fsPath}`, error);
      }
    };
    panel.webview.options = { enableScripts: true };
    void render();
    const changes = vscode.workspace.onDidChangeTextDocument((event) => {
      if (!isScriptFileOf(target, event.document.uri.fsPath)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void render(), 250);
    });
    panel.onDidDispose(() => {
      clearTimeout(timer);
      changes.dispose();
    });
    panel.webview.onDidReceiveMessage((message: unknown) => handleMetadataFormMessage(target, message, panel.webview, this.output, this.service));
  }
}

export function registerMetadataEditor(context: vscode.ExtensionContext, output: vscode.OutputChannel, service: EnvironmentService): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(METADATA_EDITOR_VIEW_TYPE, new MetadataEditorProvider(output, service), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("argano.bml.openMetadataUi", async (uri?: vscode.Uri) => {
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (targetUri === undefined || !isMetaPath(targetUri.fsPath)) {
        void vscode.window.showInformationMessage("Open a -meta.json file to switch to the Metadata UI.");
        return;
      }
      await vscode.commands.executeCommand("vscode.openWith", targetUri, METADATA_EDITOR_VIEW_TYPE);
    }),
  );
}
