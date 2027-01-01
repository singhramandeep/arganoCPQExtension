// Opens `-meta.json` files in the metadata form. "Reopen Editor With..." still offers the plain JSON editor.

import { basename } from "node:path";
import * as vscode from "vscode";
import { isScriptFileOf, scriptTargetOf } from "../shared/pathing.ts";
import { registerCommand } from "./register-command.ts";
import { configTargetOf } from "./workspace-target.ts";
import type { MetaTarget } from "./workspace-target.ts";
import { log } from "./files.ts";
import { buildMetadataView, handleMetadataFormMessage } from "./metadata-form.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import { onDidChangeRulesFiles } from "./rules-files.ts";
import { MetadataFormPresenter } from "./webviews/metadata-presenter.ts";
import { isMetaPath } from "../shared/file-kinds.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";

export const METADATA_EDITOR_VIEW_TYPE = "argano.bml.metadataEditor";

/** A `-meta.json` outside a library folder is shown as a util script's metadata. */
function targetOf(document: vscode.TextDocument): MetaTarget {
  const path = document.uri.fsPath;
  return scriptTargetOf(path) ?? configTargetOf(path) ?? { codePath: path.replace(/-meta\.json$/i, ".bml"), kind: "util", process: null, varName: basename(path, "-meta.json") };
}

class MetadataEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly output: vscode.OutputChannel;
  private readonly deps: ServerLinkDeps;

  constructor(output: vscode.OutputChannel, deps: ServerLinkDeps) {
    this.output = output;
    this.deps = deps;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const target = targetOf(document);
    const presenter = new MetadataFormPresenter();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const render = async (): Promise<void> => {
      try {
        await presenter.present(panel.webview, target.codePath, await buildMetadataView(target, panel.webview, this.output, this.deps));
      } catch (error) {
        log(this.output, `Could not show the metadata form for ${document.uri.fsPath}`, error);
      }
    };
    panel.webview.options = PAGE_OPTIONS;
    void render();
    const scheduleRender = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => void render(), 250);
    };
    const changes = vscode.workspace.onDidChangeTextDocument((event) => {
      if (isScriptFileOf(target, event.document.uri.fsPath)) scheduleRender();
    });
    // A download, Save or Deploy can give the script its link to the CPQ server.
    const statusChanges = this.deps.tracker.onDidChangeFileDecorations(scheduleRender);
    const rulesChanges = onDidChangeRulesFiles(scheduleRender);
    const settingChanges = vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && scheduleRender());
    panel.onDidDispose(() => {
      clearTimeout(timer);
      changes.dispose();
      statusChanges.dispose();
      rulesChanges.dispose();
      settingChanges.dispose();
    });
    panel.webview.onDidReceiveMessage((message: unknown) => handleMetadataFormMessage(target, message, panel.webview, this.output, this.deps.service));
  }
}

export function registerMetadataEditor(context: vscode.ExtensionContext, output: vscode.OutputChannel, deps: ServerLinkDeps): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(METADATA_EDITOR_VIEW_TYPE, new MetadataEditorProvider(output, deps), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    registerCommand("argano.bml.openMetadataUi", async (uri?: vscode.Uri) => {
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (targetUri === undefined || !isMetaPath(targetUri.fsPath)) {
        void vscode.window.showInformationMessage("Open a -meta.json file to switch to the Metadata UI.");
        return;
      }
      await vscode.commands.executeCommand("vscode.openWith", targetUri, METADATA_EDITOR_VIEW_TYPE);
    }),
  );
}
