// The Metadata panel: one metadata form beside the editor that follows the active library script.

import * as vscode from "vscode";
import { isScriptFileOf, normalizePath, scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { buildDetailsView, detailsActionOf, detailsTargetOf, runDetailsAction } from "./script-details.ts";
import type { DetailsTarget } from "./script-details.ts";
import { workspaceTargetOf } from "./workspace-target.ts";
import { latchClosedByUserAfterDispose } from "../shared/metadata-panel-policy.ts";
import { log } from "./files.ts";
import { buildMetadataView, handleMetadataFormMessage } from "./metadata-form.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import { onDidChangeRulesFiles } from "./rules-files.ts";
import { MetadataFormPresenter, messageTarget } from "./webviews/metadata-presenter.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";

const VIEW_TYPE = "argano.bml.metadataPanel";
const RENDER_DELAY_MS = 250;

function isDiffTab(): boolean {
  return vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff;
}

/** A library with its metadata, or a script of the Global BML Workspace with its details. */
type PanelTarget = ScriptTarget | DetailsTarget;

const panelTargetOf = (uri: vscode.Uri): PanelTarget | null => detailsTargetOf(uri) ?? (uri.scheme === "file" && isBmlPath(uri.fsPath) ? scriptTargetOf(uri.fsPath) : null);

class MetadataPanel implements vscode.Disposable {
  private readonly output: vscode.OutputChannel;
  private readonly deps: ServerLinkDeps;
  private panel: vscode.WebviewPanel | undefined;
  private presenter = new MetadataFormPresenter();
  private target: PanelTarget | undefined;
  /** Every script shown in this panel, by code path. */
  private readonly shown = new Map<string, PanelTarget>();
  /** Set when the user closes the panel: it stops following until opened again by command / Explorer. */
  private closedByUser = false;
  /** True while we dispose the panel because its .bml tab closed (must not set closedByUser). */
  private programmaticClose = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private renders = 0;

  constructor(output: vscode.OutputChannel, deps: ServerLinkDeps) {
    this.output = output;
    this.deps = deps;
  }

  open(target: PanelTarget): void {
    this.closedByUser = false;
    this.show(target, vscode.window.activeTextEditor?.viewColumn);
  }

  follow(editor: vscode.TextEditor | undefined): void {
    if (editor === undefined || this.closedByUser || isDiffTab()) return;
    if (!vscode.workspace.getConfiguration("argano.bml").get<boolean>("showMetadataBeside", true)) return;
    const target = panelTargetOf(editor.document.uri);
    if (target !== null && (this.panel === undefined || target.codePath !== this.target?.codePath)) this.show(target, editor.viewColumn);
  }

  /** Disposes the panel when its Script .bml tab closes, without latching closed-by-user, then follows the active editor. */
  closeIfTarget(codePath: string): void {
    if (this.target === undefined || normalizePath(this.target.codePath) !== normalizePath(codePath)) return;
    this.closeProgrammatically();
    this.follow(vscode.window.activeTextEditor);
  }

  scheduleRender(uri?: vscode.Uri): void {
    if (this.panel === undefined || this.target === undefined || (uri !== undefined && !("uri" in this.target ? this.target.uri.fsPath === uri.fsPath : isScriptFileOf(this.target, uri.fsPath)))) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.render(), RENDER_DELAY_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.closeProgrammatically();
  }

  private closeProgrammatically(): void {
    if (this.panel === undefined) return;
    this.programmaticClose = true;
    try {
      this.panel.dispose();
    } finally {
      this.programmaticClose = false;
    }
  }

  /** Never takes focus; moves beside the editor when the script is opened in the panel's own group. */
  private show(target: PanelTarget, editorColumn: vscode.ViewColumn | undefined): void {
    this.target = target;
    this.shown.set(target.codePath, target);
    if (this.panel === undefined) this.panel = this.createPanel();
    else if (this.panel.viewColumn === editorColumn) this.panel.reveal(vscode.ViewColumn.Beside, true);
    else if (!this.panel.visible) this.panel.reveal(undefined, true);
    this.panel.title = `${"uri" in target ? "Script" : "Metadata"}: ${target.varName}`;
    void this.render();
  }

  private createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      "Metadata",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { ...PAGE_OPTIONS, retainContextWhenHidden: true },
    );
    this.presenter = new MetadataFormPresenter();
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.target = undefined;
      this.closedByUser = latchClosedByUserAfterDispose({ programmatic: this.programmaticClose });
    });
    panel.webview.onDidReceiveMessage((message: unknown) => {
      const target = messageTarget(message, this.shown, this.target);
      if (target === undefined) return;
      const action = detailsActionOf(message);
      const script = "uri" in target ? workspaceTargetOf(target.uri.fsPath) : target;
      if (action !== null && "uri" in target) {
        // Every other action that changes the page opens another script.
        void runDetailsAction(target, action, this.output).then(() => (action === "copyRest" ? this.render() : undefined));
      }
      if (action === null && script !== null) void handleMetadataFormMessage(script, message, panel.webview, this.output, this.deps.service);
    });
    return panel;
  }

  private async render(): Promise<void> {
    const { panel, target } = this;
    if (panel === undefined || target === undefined) return;
    const render = ++this.renders;
    try {
      const view = await ("uri" in target ? buildDetailsView(target, panel.webview, this.output, this.deps) : buildMetadataView(target, panel.webview, this.output, this.deps));
      if (render === this.renders && this.panel === panel) await this.presenter.present(panel.webview, target.codePath, view);
    } catch (error) {
      log(this.output, `Could not show the metadata of ${target.codePath}`, error);
    }
  }
}

let instance: MetadataPanel | undefined;

/** Opens (or reveals) the Metadata panel for `target` and resumes following the active script. */
export function showMetadataPanel(target: PanelTarget): void {
  instance?.open(target);
}

/** Opens a library script from the CPQ Explorer and always shows its Metadata panel. */
export async function openExplorerScript(uri: vscode.Uri): Promise<void> {
  await vscode.commands.executeCommand("vscode.open", uri, { preview: false });
  const target = panelTargetOf(uri);
  if (target !== null) showMetadataPanel(target);
}

export function registerMetadataPanel(context: vscode.ExtensionContext, output: vscode.OutputChannel, deps: ServerLinkDeps): void {
  const panel = new MetadataPanel(output, deps);
  instance = panel;
  const watcher = vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,attributes.json,system-attributes.json,attribute-notes.json,script-types.json}");
  const refresh = (): void => panel.scheduleRender();
  context.subscriptions.push(
    panel,
    watcher,
    // A download, Save or Deploy can give the script its link to the CPQ server.
    deps.tracker.onDidChangeFileDecorations(refresh),
    onDidChangeRulesFiles(refresh),
    watcher.onDidCreate(refresh),
    watcher.onDidDelete(refresh),
    watcher.onDidChange(refresh),
    vscode.window.onDidChangeActiveTextEditor((editor) => panel.follow(editor)),
    vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && refresh()),
    vscode.workspace.onDidChangeTextDocument((event) => panel.scheduleRender(event.document.uri)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const target = panelTargetOf(document.uri);
      if (target !== null) panel.closeIfTarget(target.codePath);
    }),
    vscode.commands.registerCommand("argano.bml.openExplorerScript", (uri: vscode.Uri) => openExplorerScript(uri)),
  );
  panel.follow(vscode.window.activeTextEditor);
}
