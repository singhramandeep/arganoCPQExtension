// "BML: Show Legend" - one tab that explains the colours, marks and icons of the Explorer; a second click shows the same tab.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { registerCommand } from "../register-command.ts";
import { legendHtml } from "../webviews/legend-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

export function registerLegend(context: vscode.ExtensionContext): void {
  let panel: vscode.WebviewPanel | undefined;
  const show = (): void => {
    if (panel !== undefined) {
      panel.reveal();
      return;
    }
    panel = vscode.window.createWebviewPanel("argano.bml.legend", "Legend", vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableScripts: false });
    panel.onDidDispose(() => {
      panel = undefined;
    });
    panel.webview.html = legendHtml({ nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
  };
  context.subscriptions.push(registerCommand("argano.bml.showLegend", show), { dispose: () => panel?.dispose() });
}
