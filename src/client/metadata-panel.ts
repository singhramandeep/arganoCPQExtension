// The Metadata panel: one metadata form beside the editor that follows the active library script.

import * as vscode from "vscode";
import { isScriptFileOf, scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { log } from "./files.ts";
import { buildMetadataView, handleMetadataFormMessage } from "./metadata-form.ts";
import { MetadataFormPresenter } from "./webviews/metadata-presenter.ts";
import { isBmlPath } from "../shared/file-kinds.ts";

const VIEW_TYPE = "argano.bml.metadataPanel";
const RENDER_DELAY_MS = 250;

function isDiffTab(): boolean {
  return vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff;
}

class MetadataPanel implements vscode.Disposable {
  private readonly output: vscode.OutputChannel;
  private panel: vscode.WebviewPanel | undefined;
  private presenter = new MetadataFormPresenter();
  private target: ScriptTarget | undefined;
  /** Set when the user closes the panel: it stops following until opened again by command. */
  private closedByUser = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private renders = 0;

  constructor(output: vscode.OutputChannel) {
    this.output = output;
  }

  open(target: ScriptTarget): void {
    this.closedByUser = false;
    this.show(target, vscode.window.activeTextEditor?.viewColumn);
  }

  follow(editor: vscode.TextEditor | undefined): void {
    if (editor === undefined || this.closedByUser || editor.document.uri.scheme !== "file" || isDiffTab()) return;
    if (!vscode.workspace.getConfiguration("argano.bml").get<boolean>("showMetadataBeside", true)) return;
    if (!isBmlPath(editor.document.uri.fsPath)) return;
    const target = scriptTargetOf(editor.document.uri.fsPath);
    if (target !== null && (this.panel === undefined || target.codePath !== this.target?.codePath)) this.show(target, editor.viewColumn);
  }

  scheduleRender(uri?: vscode.Uri): void {
    if (this.panel === undefined || this.target === undefined || (uri !== undefined && !isScriptFileOf(this.target, uri.fsPath))) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.render(), RENDER_DELAY_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.panel?.dispose();
  }

  /** Never takes focus; moves beside the editor when the script is opened in the panel's own group. */
  private show(target: ScriptTarget, editorColumn: vscode.ViewColumn | undefined): void {
    this.target = target;
    if (this.panel === undefined) this.panel = this.createPanel();
    else if (this.panel.viewColumn === editorColumn) this.panel.reveal(vscode.ViewColumn.Beside, true);
    else if (!this.panel.visible) this.panel.reveal(undefined, true);
    this.panel.title = `Metadata: ${target.varName}`;
    void this.render();
  }

  private createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      "Metadata",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.presenter = new MetadataFormPresenter();
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.target = undefined;
      this.closedByUser = true;
    });
    panel.webview.onDidReceiveMessage((message: unknown) => {
      if (this.target !== undefined) void handleMetadataFormMessage(this.target, message, panel.webview, this.output);
    });
    return panel;
  }

  private async render(): Promise<void> {
    const { panel, target } = this;
    if (panel === undefined || target === undefined) return;
    const render = ++this.renders;
    try {
      const view = await buildMetadataView(target, panel.webview, this.output);
      if (render === this.renders && this.panel === panel) await this.presenter.present(panel.webview, target.codePath, view);
    } catch (error) {
      log(this.output, `Could not show the metadata of ${target.codePath}`, error);
    }
  }
}

let instance: MetadataPanel | undefined;

/** Opens (or reveals) the Metadata panel for `target` and resumes following the active script. */
export function showMetadataPanel(target: ScriptTarget): void {
  instance?.open(target);
}

export function registerMetadataPanel(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const panel = new MetadataPanel(output);
  instance = panel;
  const watcher = vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,attributes.json}");
  const refresh = (): void => panel.scheduleRender();
  context.subscriptions.push(
    panel,
    watcher,
    watcher.onDidCreate(refresh),
    watcher.onDidDelete(refresh),
    watcher.onDidChange(refresh),
    vscode.window.onDidChangeActiveTextEditor((editor) => panel.follow(editor)),
    vscode.workspace.onDidChangeTextDocument((event) => panel.scheduleRender(event.document.uri)),
  );
  panel.follow(vscode.window.activeTextEditor);
}
