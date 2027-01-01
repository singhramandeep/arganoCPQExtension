// The Script panel: one panel beside the editor that follows the active script, with every option of the script in tabs.
// It holds no logic of its own: an option runs the command of the menus, with all its checks and questions.

import { isReadOnly } from "../shared/environments.ts";
import { randomBytes } from "node:crypto";
import { statSync } from "node:fs";
import * as vscode from "vscode";
import { isBmlPath } from "../shared/file-kinds.ts";
import { isDocumentOf } from "../shared/developer-document.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { isScriptFileOf, normalizePath, scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import type { LibraryUse, LibraryUseParams, LibraryUser, LibraryUsers } from "../shared/library-users.ts";
import { historyRow } from "../shared/script-history.ts";
import { codeFacts, optionById, PANEL_TABS, shownTab, tabsOf, whyNot } from "../shared/script-options.ts";
import { changesSite, publishNeeds } from "../shared/access.ts";
import type { Environment } from "../shared/environments.ts";
import { PERMISSIONS, type PermissionId } from "../shared/service-contract.ts";
import { accessRefusal, onDidChangeAccess } from "./access-gate.ts";
import type { AccessFacts, PanelTab, ScriptArea, ScriptFacts, ScriptOption } from "../shared/script-options.ts";
import { latchClosedByUserAfterDispose } from "../shared/script-panel-policy.ts";
import { countLines } from "../shared/script-size.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { STATUS_THEME_COLORS } from "../shared/script-status.ts";
import type { ServerLink } from "../shared/server-link.ts";
import { isUnchanged } from "../shared/update-decision.ts";
import { localScript } from "./apply-download.ts";
import { compareStored, historyOf, openStored, restoreStored } from "./commands/conflicts.ts";
import type { ConflictDeps } from "./commands/conflicts.ts";
import { documentPathOf, showDocumentPreview } from "./commands/developer-document.ts";
import { readLiveOrDiskText } from "./commands/validate.ts";
import { showErrorMessage } from "./dialogs.ts";
import { log, readTextFile } from "./files.ts";
import { buildMetadataTab, handleMetadataFormMessage } from "./metadata-form.ts";
import type { MetadataTab } from "./metadata-form.ts";
import { connectPanel } from "./panel-link.ts";
import { registerCommand } from "./register-command.ts";
import { onDidChangeRulesFiles } from "./rules-files.ts";
import { buildCpqPlace, buildDetailsTab, buildWorkspaceVersions, detailsActionOf, detailsTargetOf, libraryPathOf, runDetailsAction } from "./script-details.ts";
import type { DetailsTarget } from "./script-details.ts";
import { scriptResults } from "./script-results.ts";
import type { ScriptReviewTab } from "./script-review-tab.ts";
import { scriptRules } from "./script-rules.ts";
import { serverLinkOf } from "./server-link.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import { messageTarget } from "./webviews/metadata-presenter.ts";
import { usedByHtml, usersNotDownloadedHtml, usersUnknownHtml } from "./webviews/metadata-html.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";
import { METADATA_BODY, codeTabHtml, cpqTabHtml, documentTabHtml, partId, reviewTabHtml, scriptPanelHtml, topHtml, versionsTabHtml, workspaceCpqTabHtml } from "./webviews/script-panel-html.ts";
import type { PanelDocument } from "./webviews/script-panel-html.ts";
import { configTargetOf, editableTargetOf } from "./workspace-target.ts";
import { loadParameters } from "./meta-context.ts";
import { insertTextOf } from "../shared/insert-name.ts";
import { isEditableList } from "../shared/meta-panel-model.ts";

const VIEW_TYPE = "argano.bml.scriptPanel";
const RENDER_DELAY_MS = 250;
const NO_LIBRARY_NOTE = "<p>This file is not in a CPQ library, so it has no metadata. <strong>Move to CPQ Library</strong> is in the CPQ tab.</p>";

export interface ScriptPanelDeps extends ServerLinkDeps, ConflictDeps {
  service: ServerLinkDeps["service"];
  tracker: ServerLinkDeps["tracker"];
  reviews: ScriptReviewTab;
  libraryUse: (params: LibraryUseParams) => Promise<LibraryUse>;
}

/** A file outside the CPQ folders. */
interface LooseTarget {
  codePath: string;
  varName: string;
  isLoose: true;
}

/** A library with its metadata, a script of the Global BML Workspace with its details, or a loose file. */
type PanelTarget = ScriptTarget | DetailsTarget | LooseTarget;

function panelTargetOf(uri: vscode.Uri): PanelTarget | null {
  const known = detailsTargetOf(uri) ?? (uri.scheme === "file" && isBmlPath(uri.fsPath) ? scriptTargetOf(uri.fsPath) : null);
  if (known !== null) return known;
  if (uri.scheme !== "file" || !isBmlPath(uri.fsPath)) return null;
  return { codePath: uri.fsPath, varName: uri.path.split("/").at(-1) ?? uri.fsPath, isLoose: true };
}

const uriOf = (target: PanelTarget): vscode.Uri => ("uri" in target ? target.uri : vscode.Uri.file(target.codePath));

function areaOf(target: PanelTarget): ScriptArea {
  if ("isLoose" in target) return "loose";
  if (!("uri" in target)) return "library";
  if (target.uri.scheme !== "file") return "result";
  return workspaceScriptOf(target.uri.fsPath)?.area === "openWorkspace" ? "copy" : "readOnly";
}

/** What the user has open in the Versions tab of one script. */
interface VersionsView {
  openId: string | null;
  view: "changes" | "full";
  ticked: Set<string>;
}

const isDiffTab = (): boolean => vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff;

interface PanelState {
  facts: ScriptFacts;
  code: string;
  link: ServerLink | null;
  status: { words: string; color: string } | null;
  hasLibrary: boolean;
}

class ScriptPanel implements vscode.Disposable {
  private readonly output: vscode.OutputChannel;
  private readonly deps: ScriptPanelDeps;
  private panel: vscode.WebviewPanel | undefined;
  private target: PanelTarget | undefined;
  /** The tab the user chose. It stays when another script becomes active. */
  private tab: PanelTab = "metadata";
  /** Every script shown in this panel, by code path. */
  private readonly shown = new Map<string, PanelTarget>();
  private readonly cursors = new Map<string, vscode.Position>();
  /** The scripts where the user put the cursor, so that a name can be inserted there. */
  private readonly clicked = new Set<string>();
  /** What the "Used by" list of the shown library has, so that the page can only open these. */
  private users: { codePath: string; list: readonly LibraryUser[] } | undefined;
  /** Another script can have changed. Typing in this one changes nothing in its list. */
  private isUsersDue = true;
  private readonly versionViews = new Map<string, VersionsView>();
  /** Tabs with something new, by code path. */
  private readonly readyTabs = new Map<string, Set<PanelTab>>();
  /** How many reviews or documents were started from the panel and still run, by `<code path>|<tab>`. */
  private readonly waiting = new Map<string, number>();
  /** Set when the user closes the panel: it stops following until opened again by command / Explorer. */
  private closedByUser = false;
  /** True while we dispose the panel because its .bml tab closed (must not set closedByUser). */
  private programmaticClose = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private renders = 0;
  /** What the page was made for; its parts can be sent as long as this is the same. */
  private frame: string | undefined;
  /** Counts what makes the Metadata tab due again; moving the cursor does not. It stays due until a page with the last change was shown, also when a newer drawing overtakes this one. */
  private metadataChange = 1;
  private shownChange = 0;
  /** The page must go to `tab`, because the panel changed it and not the user. */
  private isTabMoved = false;
  /** The page has all of its content from `html`: nothing was sent to it since. */
  private isPageFresh = false;

  constructor(output: vscode.OutputChannel, deps: ScriptPanelDeps) {
    this.output = output;
    this.deps = deps;
  }

  open(target: PanelTarget, tab?: PanelTab): void {
    this.closedByUser = false;
    if (tab !== undefined) this.moveTo(tab);
    this.show(target, vscode.window.activeTextEditor?.viewColumn);
  }

  follow(editor: vscode.TextEditor | undefined): void {
    if (editor === undefined || this.closedByUser || isDiffTab()) return;
    const target = panelTargetOf(editor.document.uri);
    if (target === null) return;
    this.cursors.set(target.codePath, editor.selection.active);
    if (!vscode.workspace.getConfiguration("argano.bml").get<boolean>("showMetadataBeside", true)) return;
    // A loose file does not open the panel by itself, because it has no metadata.
    if (this.panel === undefined && "isLoose" in target) return;
    if (this.panel === undefined || target.codePath !== this.target?.codePath) this.show(target, editor.viewColumn);
  }

  /** `byUser` is false when VS Code or a command moved the cursor, for example when a link opened the script. */
  cursorMoved(editor: vscode.TextEditor, byUser: boolean): void {
    const target = panelTargetOf(editor.document.uri);
    if (target === null) return;
    this.cursors.set(target.codePath, editor.selection.active);
    if (byUser && !this.clicked.has(target.codePath)) {
      this.clicked.add(target.codePath);
      if (target.codePath === this.target?.codePath) void this.sendCursor(target);
    }
    if (this.tab === "code" && target.codePath === this.target?.codePath) this.schedule();
  }

  /** Disposes the panel when its Script .bml tab closes, without latching closed-by-user, then follows the active editor. */
  closeIfTarget(codePath: string): void {
    // VS Code chooses the cursor when the script opens again.
    this.clicked.delete(codePath);
    if (this.target === undefined || normalizePath(this.target.codePath) !== normalizePath(codePath)) return;
    this.closeProgrammatically();
    this.follow(vscode.window.activeTextEditor);
  }

  scheduleRender(uri?: vscode.Uri): void {
    if (this.target === undefined || (uri !== undefined && !this.isAbout(this.target, uri))) return;
    this.metadataChange++;
    if (uri === undefined) this.isUsersDue = true;
    this.schedule();
  }

  /** See PanelLink. */
  async ready(uri: vscode.Uri, tab: PanelTab, message: string): Promise<void> {
    const target = panelTargetOf(uri);
    if (target === null) return;
    const isShown = this.panel?.visible === true && this.target?.codePath === target.codePath;
    if (isShown && (this.tab === tab || this.waiting.has(`${target.codePath}|${tab}`))) {
      this.moveTo(tab);
      return this.render();
    }
    this.readyTabs.set(target.codePath, new Set([...(this.readyTabs.get(target.codePath) ?? []), tab]));
    if (isShown) this.schedule();
    // Not awaited: the message can stay open for a long time.
    const answer = async (): Promise<void> => void ((await vscode.window.showInformationMessage(message, "Show")) === "Show" && (await openScriptTab(uri, tab)));
    answer().catch((error: unknown) => {
      log(this.output, `Could not open ${uri.fsPath}`, error);
      void showErrorMessage("The script could not be opened. It may be deleted.");
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.closeProgrammatically();
  }

  private isAbout(target: PanelTarget, uri: vscode.Uri): boolean {
    if ("uri" in target) return target.uri.fsPath === uri.fsPath;
    return "isLoose" in target ? normalizePath(target.codePath) === normalizePath(uri.fsPath) : isScriptFileOf(target, uri.fsPath);
  }

  private schedule(): void {
    if (this.panel === undefined) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.render(), RENDER_DELAY_MS);
  }

  private moveTo(tab: PanelTab): void {
    this.tab = tab;
    this.isTabMoved = true;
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
    this.metadataChange++;
    if (this.panel === undefined) this.panel = this.createPanel();
    else if (this.panel.viewColumn === editorColumn) this.panel.reveal(vscode.ViewColumn.Beside, true);
    else if (!this.panel.visible) this.panel.reveal(undefined, true);
    this.panel.title = `Script: ${target.varName}`;
    void this.render();
  }

  private createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, "Script", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { ...PAGE_OPTIONS, retainContextWhenHidden: true });
    this.frame = undefined;
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.target = undefined;
      this.closedByUser = latchClosedByUserAfterDispose({ programmatic: this.programmaticClose });
    });
    panel.webview.onDidReceiveMessage((message: unknown) => this.receive(message, panel.webview));
    return panel;
  }

  private async receive(message: unknown, webview: vscode.Webview): Promise<void> {
    const target = messageTarget(message, this.shown, this.target);
    if (target === undefined) return;
    try {
      await this.handle(target, message, webview);
    } catch (error) {
      log(this.output, `The Script panel could not do this for ${target.codePath}`, error);
      void showErrorMessage(`This did not work: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async handle(target: PanelTarget, message: unknown, webview: vscode.Webview): Promise<void> {
    const { type, tab, option, line, action, id, list, name } = (message ?? {}) as Record<string, unknown>;
    if (type === "loaded") return this.pageLoaded();
    if (type === "tab") return this.chooseTab(tab);
    if (type === "used") return this.openUser(target, (message as { at?: unknown }).at);
    if (type === "run") {
      const place = this.deps.service.placeOf(uriOf(target).fsPath);
      if ((message as { command?: unknown }).command === "getAllCode") await vscode.commands.executeCommand("argano.bml.getAllCode", place === null ? undefined : { customer: place.customer, environmentName: place.environment });
      return;
    }
    if (type === "option") return this.run(target, optionById(option));
    if (type === "goto") return typeof line === "number" ? void (await this.focusScript(target, new vscode.Position(Math.max(0, line - 1), 0))) : undefined;
    if (type === "review") return this.review(target, String(action));
    if (type === "document") return this.openDocument(target, String(action));
    if (type === "version") return this.version(target, String(action), String(id));
    const ofDetails = detailsActionOf(message);
    if (ofDetails !== null && "uri" in target) {
      const act = (): Promise<void> => runDetailsAction(target, ofDetails, this.output);
      await (ofDetails === "review" ? this.whileWaiting(target, "review", act) : act());
      // Every other action that changes the page opens another script.
      if (ofDetails === "copyRest") this.scheduleRender();
      return;
    }
    if (type === "insert") return this.insert(target, list, name);
    if (type === "table") return this.openTable(target, name);
    const script = "uri" in target ? (editableTargetOf(target.uri.fsPath) ?? configTargetOf(target.uri.fsPath)) : "isLoose" in target ? null : target;
    if (script !== null) await handleMetadataFormMessage(script, message, webview, this.output, this.deps.service);
  }

  /** What was sent before the page listened is lost, and a page that VS Code loads again starts with its old content. */
  private pageLoaded(): void {
    void this.sendUsers();
    if (this.target !== undefined) void this.sendCursor(this.target);
    if (!this.isPageFresh) {
      this.metadataChange++;
      this.isTabMoved = true;
      this.schedule();
    }
    this.isPageFresh = false;
  }

  private chooseTab(tab: unknown): Promise<void> | undefined {
    const chosen = PANEL_TABS.find((t) => t === tab);
    if (chosen === undefined) return undefined;
    this.tab = chosen;
    this.isTabMoved = false;
    return this.render();
  }

  private review(target: PanelTarget, action: string): Promise<void> {
    const handle = (): Promise<void> => this.deps.reviews.handle(uriOf(target), action);
    return action === "again" ? this.whileWaiting(target, "review", handle) : handle();
  }

  /** Remembers that the user waits for this tab in the panel, as long as `work` runs. */
  private async whileWaiting(target: PanelTarget, tab: PanelTab, work: () => Promise<void> | void): Promise<void> {
    const key = `${target.codePath}|${tab}`;
    this.waiting.set(key, (this.waiting.get(key) ?? 0) + 1);
    try {
      await work();
    } finally {
      const left = (this.waiting.get(key) ?? 1) - 1;
      if (left > 0) this.waiting.set(key, left);
      else this.waiting.delete(key);
    }
  }

  private async run(target: PanelTarget, option: ScriptOption | undefined): Promise<void> {
    if (option === undefined) return;
    // The page can be older than the script.
    if (whyNot(option.id, (await this.read(target)).facts) !== null) return this.render();
    const command = `argano.bml.${option.id}`;
    if (option.gets === "row") {
      await vscode.commands.executeCommand(command, { kind: "script", path: uriOf(target).fsPath, label: target.varName, variableName: target.varName });
      return;
    }
    // Commands look at the active editor, and would otherwise open the script a second time in the panel's own group.
    await this.focusScript(target, option.gets === "cursor" ? this.cursors.get(target.codePath) : undefined);
    const start = async (): Promise<void> => void (await vscode.commands.executeCommand(command, ...(option.gets === "cursor" ? [] : [uriOf(target)])));
    await (option.place === "review" || option.place === "document" ? this.whileWaiting(target, option.place, start) : start());
    this.scheduleRender();
  }

  private async focusScript(target: PanelTarget, position?: vscode.Position): Promise<void> {
    const uri = uriOf(target);
    const isTarget = (other: vscode.Uri): boolean => other.toString() === uri.toString();
    const inTab = vscode.window.tabGroups.all.find((group) => group.tabs.some((tab) => tab.input instanceof vscode.TabInputText && isTarget(tab.input.uri)));
    const other = this.panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
    const viewColumn = vscode.window.visibleTextEditors.find((editor) => isTarget(editor.document.uri))?.viewColumn ?? inTab?.viewColumn ?? other;
    await vscode.window.showTextDocument(uri, { viewColumn, preview: false, ...(position !== undefined && { selection: new vscode.Range(position, position) }) });
  }

  /** Puts a name of the lists at the cursor. The user can undo it, and saves the script. */
  private async insert(target: PanelTarget, list: unknown, name: unknown): Promise<void> {
    const position = this.clicked.has(target.codePath) ? this.cursors.get(target.codePath) : undefined;
    const script = "isLoose" in target ? null : "uri" in target ? (editableTargetOf(target.codePath) ?? configTargetOf(target.codePath)) : target;
    if (position === undefined || script === null || !isEditableList(list) || typeof name !== "string") return;
    const caller = script.kind === "configuration" ? { ...script, kind: "util" as const, process: null } : script;
    const text = insertTextOf(list, name, list === "libraryFunctions" ? await loadParameters(caller, name) : []);
    if (text === null) return;
    const document = await vscode.workspace.openTextDocument(uriOf(target));
    const at = document.validatePosition(position);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, at, text);
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error("the script could not be changed");
    await this.focusScript(target, at.translate(0, text.length));
  }

  private async openTable(target: PanelTarget, name: unknown): Promise<void> {
    const path = uriOf(target).fsPath;
    const place = this.deps.service.placeOf(path);
    const root = workspaceScriptOf(path)?.root;
    if (typeof name !== "string" || place === null || root === undefined) return;
    await vscode.commands.executeCommand("argano.bml.openDataTable", { customer: place.customer, environmentName: place.environment, envPath: root, tableName: name });
  }

  /** The library that other scripts call: null when it is not downloaded, undefined for a script that is no library. */
  private calledPath(target: PanelTarget): string | null | undefined {
    if ("isLoose" in target) return undefined;
    return "uri" in target ? libraryPathOf(target) : target.codePath;
  }

  private async sendUsers(): Promise<void> {
    const { panel, target } = this;
    const called = target === undefined ? undefined : this.calledPath(target);
    if (panel === undefined || target === undefined || called === undefined) return;
    this.isUsersDue = false;
    if (called === null) return void (await panel.webview.postMessage({ type: "users", script: target.codePath, html: usersNotDownloadedHtml() }));
    let usedBy: LibraryUsers | null = null;
    try {
      ({ usedBy } = await this.deps.libraryUse({ path: called, code: "" }));
    } catch (error) {
      log(this.output, `Could not list the scripts that call ${target.codePath}`, error);
    }
    if (this.panel !== panel || this.target?.codePath !== target.codePath) return;
    this.users = { codePath: target.codePath, list: usedBy?.users ?? [] };
    await panel.webview.postMessage({ type: "users", script: target.codePath, html: usedBy === null ? usersUnknownHtml() : usedByHtml(usedBy) });
  }

  private async sendCursor(target: PanelTarget): Promise<void> {
    if (this.clicked.has(target.codePath)) await this.panel?.webview.postMessage({ type: "cursor", script: target.codePath });
  }

  private async openUser(target: PanelTarget, at: unknown): Promise<void> {
    const user = this.users?.codePath === target.codePath && typeof at === "number" ? this.users.list[at] : undefined;
    if (user === undefined) return;
    const position = new vscode.Position(Math.max(0, user.lines[0] - 1), 0);
    const viewColumn = this.panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
    await vscode.window.showTextDocument(vscode.Uri.file(user.path), { viewColumn, selection: new vscode.Range(position, position) });
  }

  private async openDocument(target: PanelTarget, action: string): Promise<void> {
    const path = documentPathOf(uriOf(target).fsPath);
    if (path === null) return;
    if (action === "preview") await showDocumentPreview(path);
    else if (action === "pdf") await vscode.commands.executeCommand("argano.bml.saveDocumentAsPdf", uriOf(target));
    else if (action === "open") await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(path), "default");
  }

  private viewOf(target: PanelTarget): VersionsView {
    const known = this.versionViews.get(target.codePath) ?? { openId: null, view: "changes", ticked: new Set<string>() };
    this.versionViews.set(target.codePath, known);
    return known;
  }

  private async version(target: PanelTarget, action: string, id: string): Promise<void> {
    if (areaOf(target) !== "library") return;
    const path = uriOf(target).fsPath;
    const view = this.viewOf(target);
    const history = historyOf(path, this.deps.versions);
    const version = history.find((v) => v.id === id);
    if (action === "compare") {
      const [older, newer] = history.filter((v) => view.ticked.has(v.id)).reverse();
      if (newer !== undefined) await compareStored(path, older, newer);
      return;
    }
    // A version can be gone after its last day, or after an environment was deleted.
    if (version === undefined) return this.render();
    if (action === "toggle") view.openId = view.openId === id ? null : id;
    else if (action === "changes" || action === "full") view.view = action;
    else if (action === "tick") view.ticked = view.ticked.has(id) ? new Set([...view.ticked].filter((t) => t !== id)) : new Set([...view.ticked, id].slice(-2));
    else if (action === "beside") return compareStored(path, version, null);
    else if (action === "readOnly") return openStored(path, version);
    else if (action === "copy") {
      await vscode.env.clipboard.writeText(version.bml);
      vscode.window.setStatusBarMessage("Copied the code of this version", 3000);
      return;
    } else if (action === "restore") {
      if (await restoreStored(path, version, this.deps)) this.metadataChange++;
    }
    return this.render();
  }

  private async read(target: PanelTarget): Promise<PanelState> {
    const { service, tracker, versions } = this.deps;
    const uri = uriOf(target);
    const area = areaOf(target);
    const library = "uri" in target || "isLoose" in target ? null : target;
    const code = (await readLiveOrDiskText(uri)) ?? "";
    const link = library === null ? null : serverLinkOf(library, this.deps);
    const local = library === null ? null : await localScript(uri.fsPath);
    const fetched = library === null ? null : versions.fetched(uri.fsPath);
    const shown = library === null ? null : await tracker.shownStatus(uri.fsPath);
    const cursor = this.cursors.get(target.codePath);
    const offset = cursor === undefined ? null : offsetIn(code, cursor);
    const environment = service.detect(uri.fsPath)?.environment;
    return {
      code,
      link,
      hasLibrary: "uri" in target && typeof libraryPathOf(target) === "string",
      status: shown === null ? null : { words: shown.words, color: STATUS_THEME_COLORS[shown.color] },
      facts: {
        area,
        kind: library?.kind ?? null,
        isUnselected: service.isUnselected(uri.fsPath),
        isLeftOut: uri.scheme === "file" && scriptRules(uri.fsPath, this.output).isLeftOut,
        isReadOnlySite: environment !== undefined && isReadOnly(environment),
        access: accessFacts(environment),
        noServerPage: link === null ? "Only for a library of an environment in the settings." : "reason" in link ? link.reason : null,
        hasConflict: library !== null && versions.conflict(uri.fsPath) !== undefined,
        fetched: fetched === null || local === null ? "unknown" : isUnchanged(local, fetched) ? "same" : "changed",
        code: codeFacts(code, offset),
      },
    };
  }

  private async metadataOf(target: PanelTarget): Promise<MetadataTab> {
    if ("isLoose" in target) return { html: NO_LIBRARY_NOTE };
    return "uri" in target ? buildDetailsTab(target, this.output, this.deps) : buildMetadataTab(target, this.output, this.deps.service);
  }

  private async documentOf(target: PanelTarget, code: string): Promise<PanelDocument | null> {
    const path = documentPathOf(uriOf(target).fsPath);
    const markdown = path === null ? null : await readTextFile(path);
    if (path === null || markdown === null) return null;
    const saved = statSync(path, { throwIfNoEntry: false });
    return { markdown, at: (saved?.mtime ?? new Date()).toISOString(), isOutdated: !isDocumentOf(markdown, code) };
  }

  private async tabHtml(tab: PanelTab, target: PanelTarget, { facts, code }: PanelState): Promise<string> {
    const uri = uriOf(target);
    if (facts.isUnselected && (tab === "review" || tab === "document" || tab === "versions")) return `<p>${PROCESS_NOT_SELECTED_MESSAGE}</p>`;
    if (tab === "cpq" && "uri" in target) return workspaceCpqTabHtml(facts, buildCpqPlace(target));
    if (tab === "versions" && "uri" in target) return buildWorkspaceVersions(target, code);
    if (tab === "cpq") return cpqTabHtml(facts, scriptResults.of(uri.fsPath), code);
    if (tab === "code") return codeTabHtml(facts);
    if (tab === "review") return reviewTabHtml(facts, await this.deps.reviews.html(uri));
    if (tab === "document") return documentTabHtml(facts, await this.documentOf(target, code));
    if (tab !== "versions") return "";
    const current = { bml: code, meta: (await localScript(uri.fsPath))?.meta ?? null };
    const rows = historyOf(uri.fsPath, this.deps.versions).map((version) => historyRow(version, current));
    const view = this.viewOf(target);
    view.ticked = new Set([...view.ticked].filter((id) => rows.some((row) => row.id === id)));
    return versionsTabHtml(facts, { ...view, rows, current: { bml: code, lines: countLines(code).total } });
  }

  private async render(): Promise<void> {
    const { panel, target } = this;
    if (panel === undefined || target === undefined) return;
    const render = ++this.renders;
    const change = this.metadataChange;
    const isMetadataDue = change !== this.shownChange || this.frame === undefined;
    try {
      const state = await this.read(target);
      const tab = shownTab(this.tab, state.facts.area);
      const metadata = isMetadataDue ? await this.metadataOf(target) : null;
      const shown = await this.tabHtml(tab, target, state);
      if (render !== this.renders || this.panel !== panel) return;
      this.readyTabs.get(target.codePath)?.delete(tab);
      await this.present(panel, target, { state, tab, metadata, shown });
      if (isMetadataDue) this.shownChange = change;
      // A new page asks for them itself, when it can show them.
      if (this.isUsersDue && !this.isPageFresh) await this.sendUsers();
    } catch (error) {
      log(this.output, `Could not show the Script panel of ${target.codePath}`, error);
    }
  }

  /** Setting `html` loads the page again and loses focus and typing, so a page of the same script gets only its parts. */
  private async present({ webview }: vscode.WebviewPanel, target: PanelTarget, view: { state: PanelState; tab: PanelTab; metadata: MetadataTab | null; shown: string }): Promise<void> {
    const { state, tab, metadata, shown } = view;
    const { area } = state.facts;
    const place = this.deps.service.placeOf(uriOf(target).fsPath);
    const top = topHtml(state);
    const ready = [...(this.readyTabs.get(target.codePath) ?? [])].filter((t) => tabsOf(area).includes(t));
    const frameOf = (hasForm: boolean): string => JSON.stringify([target.codePath, place, area, hasForm]);
    const hasForm = metadata === null ? this.frame === frameOf(true) : metadata.update !== undefined;
    const isTabMoved = this.isTabMoved;
    this.isTabMoved = false;
    if (metadata !== null && this.frame !== frameOf(hasForm)) {
      this.frame = frameOf(hasForm);
      this.isPageFresh = true;
      webview.html = scriptPanelHtml({ codePath: target.codePath, name: target.varName, area, place, tab, ready, top, metadata: metadata.html, hasForm, hasUsedBy: this.calledPath(target) !== undefined, canInsert: this.clicked.has(target.codePath), shown, nonce: randomBytes(16).toString("hex"), cspSource: webview.cspSource });
      return;
    }
    const parts: Record<string, string> = { top };
    if (tab !== "metadata") parts[partId(tab)] = shown;
    if (metadata !== null && !hasForm) parts[METADATA_BODY] = metadata.html;
    this.isPageFresh = false;
    if (metadata?.update !== undefined) await webview.postMessage(metadata.update);
    await webview.postMessage({ type: "parts", parts, ready, ...(isTabMoved && { tab }) });
  }
}

/** The place of a cursor in the text; the text can be shorter by now. */
/** With the same questions that Save, Deploy and the other commands ask when they run. */
function accessFacts(environment: Environment | undefined): AccessFacts {
  const url = environment?.url;
  const reasonFor = (permission: PermissionId): string | undefined => {
    const needs = environment !== undefined && (permission === "save" || permission === "deploy") ? publishNeeds(permission, environment.type) : [permission];
    return accessRefusal({ needs, does: changesSite(permission) ? "write" : undefined, url })?.text;
  };
  return {
    site: url === undefined ? null : (accessRefusal({ needs: [], does: "read", url })?.text ?? null),
    permissions: Object.fromEntries(PERMISSIONS.map((permission) => [permission, reasonFor(permission)]).filter(([, reason]) => reason !== undefined)),
  };
}

function offsetIn(code: string, { line, character }: vscode.Position): number {
  const starts = code.split("\n");
  const before = starts.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0);
  return Math.min(code.length, before + Math.min(character, starts[line]?.length ?? 0));
}

let instance: ScriptPanel | undefined;

/** Opens (or reveals) the Script panel for a script and follows the active script again. False when the file is no script. */
export function showScriptPanel(uri: vscode.Uri, tab?: PanelTab): boolean {
  const target = panelTargetOf(uri);
  if (target !== null) instance?.open(target, tab);
  return target !== null;
}

/** Opens a script from the CPQ Explorer and always shows its Script panel. */
export async function openExplorerScript(uri: vscode.Uri): Promise<void> {
  await vscode.commands.executeCommand("vscode.open", uri, { preview: false });
  showScriptPanel(uri);
}

async function openScriptTab(uri: vscode.Uri, tab: PanelTab): Promise<void> {
  if (!vscode.window.visibleTextEditors.some((editor) => editor.document.uri.toString() === uri.toString())) await vscode.commands.executeCommand("vscode.open", uri, { preview: false });
  showScriptPanel(uri, tab);
}

export function registerScriptPanel(context: vscode.ExtensionContext, output: vscode.OutputChannel, deps: ScriptPanelDeps): void {
  const panel = new ScriptPanel(output, deps);
  instance = panel;
  connectPanel({ open: openScriptTab, ready: (uri, tab, message) => panel.ready(uri, tab, message) });
  const watcher = vscode.workspace.createFileSystemWatcher("**/{*.bml,*-meta.json,attributes.json,system-attributes.json,configuration-attributes.json,attribute-notes.json,script-types.json,bml-developer-docs/**/*.md}");
  const refresh = (): void => panel.scheduleRender();
  context.subscriptions.push(
    panel,
    watcher,
    // A download, Save or Deploy can give the script its link to the CPQ server.
    deps.tracker.onDidChangeFileDecorations(refresh),
    scriptResults.onDidChange(refresh),
    deps.reviews.onDidChange((uri) => panel.scheduleRender(uri)),
    onDidChangeRulesFiles(refresh),
    onDidChangeAccess(refresh),
    watcher.onDidCreate(refresh),
    watcher.onDidDelete(refresh),
    watcher.onDidChange(refresh),
    vscode.window.onDidChangeActiveTextEditor((editor) => panel.follow(editor)),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor, kind }) => panel.cursorMoved(textEditor, kind === vscode.TextEditorSelectionChangeKind.Mouse || kind === vscode.TextEditorSelectionChangeKind.Keyboard)),
    vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && refresh()),
    vscode.workspace.onDidChangeTextDocument((event) => panel.scheduleRender(event.document.uri)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const target = panelTargetOf(document.uri);
      if (target !== null) panel.closeIfTarget(target.codePath);
    }),
    registerCommand("argano.bml.openExplorerScript", (uri: vscode.Uri) => openExplorerScript(uri)),
  );
  panel.follow(vscode.window.activeTextEditor);
}
