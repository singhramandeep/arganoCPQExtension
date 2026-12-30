// Opens the page Update to a New Version and runs its buttons. The page sends only the name of a button, never an address or a path.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { RELEASES_URL, downloadUrl, editorOf } from "../shared/update-check.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";
import { UPDATE_PAGE_TITLE, updatePageHtml } from "./webviews/update-html.ts";
import type { FailedUpdate, UpdatePageAction } from "./webviews/update-html.ts";

export const openInBrowser = (url: string): Thenable<boolean> => vscode.env.openExternal(vscode.Uri.parse(url));

const ACTIONS: Record<UpdatePageAction, (failed: FailedUpdate) => unknown> = {
  download: ({ version }) => openInBrowser(downloadUrl(version)),
  copyPath: async ({ file }) => {
    if (file === null) return;
    await vscode.env.clipboard.writeText(file);
    vscode.window.setStatusBarMessage("Path copied", 3000);
  },
  showInFolder: ({ file }) => file !== null && vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(file)),
  chooseFile: () => vscode.commands.executeCommand("workbench.extensions.action.installVSIX"),
  reload: () => vscode.commands.executeCommand("workbench.action.reloadWindow"),
  environments: () => vscode.commands.executeCommand("argano.bml.manageEnvironments"),
  releases: () => openInBrowser(RELEASES_URL),
};

let open: { panel: vscode.WebviewPanel; failed: FailedUpdate } | undefined;

export function openUpdatePage(failed: FailedUpdate): void {
  if (open === undefined) {
    const panel = vscode.window.createWebviewPanel("argano.bml.update", UPDATE_PAGE_TITLE, vscode.ViewColumn.Active, PAGE_OPTIONS);
    const current = { panel, failed };
    open = current;
    panel.onDidDispose(() => (open = undefined));
    panel.webview.onDidReceiveMessage(async (message: { type?: string } | undefined) => {
      const type = message?.type ?? "";
      if (Object.hasOwn(ACTIONS, type)) await ACTIONS[type as UpdatePageAction](current.failed);
    });
  } else {
    open.failed = failed;
    open.panel.reveal();
  }
  const { webview } = open.panel;
  webview.html = updatePageHtml({ ...failed, editor: editorOf(vscode.env.appName), nonce: randomBytes(16).toString("hex"), cspSource: webview.cspSource });
}
