// Runs inside the VS Code extension host (see scripts/screenshots.mjs). Puts VS Code into each state the guides show
// and asks the outer script to take the picture.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { acmePeople, APPROVAL_CODE, changePeople, PICTURED } from "./acme-people.ts";
import { answerForAcme } from "./acme-site.ts";
import { offerVersion } from "./github.ts";
import { clickInMessage, clickInPage, clickRow, closeOtherLists, inWebview, isInPage, pointAt, pressEscape } from "./webview-text.ts";

const signalDir = process.env.BML_SHOT_DIR ?? "";
const workspaceRoot = process.env.BML_SHOT_WORKSPACE ?? "";
const only = process.env.BML_SHOT_ONLY ?? "";
const PLACE = { customerName: "Acme", environmentName: "DEV" };
const site = join(workspaceRoot, "Acme", "DEV");
const people = acmePeople();

const library = (name: string, env = "DEV"): vscode.Uri => vscode.Uri.file(join(workspaceRoot, "Acme", env, "developerTools", "bmlLibrary", name, `${name}.bml`));
const commerce = (name: string): vscode.Uri => vscode.Uri.file(join(site, "commerceAndDocuments", "processDefinition", "oraclecpqo", "transaction", "libraries", name, `${name}.bml`));
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const cmd = (command: string, ...args: unknown[]): Thenable<unknown> => vscode.commands.executeCommand(command, ...args);

/** Parts of the VS Code window, to cut a picture to. */
const EDITOR = ".part.editor";
const TABS = ".part.editor .tabs-and-actions-container";
const SIDE_BAR = ".part.sidebar";
const PANEL = ".part.panel";
const BOTTOM_BAR = ".part.statusbar";
const QUICK_INPUT = ".quick-input-widget";
const MENU = ".context-view .monaco-submenu";

interface Cut {
  /** The picture holds all of these; without them it is the whole window. */
  crop?: string[];
  margin?: number;
  width?: number;
  height?: number;
  /** Time for VS Code to finish drawing. */
  settle?: number;
}

async function until<T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await probe();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Waited too long for ${description}`);
    await sleep(200);
  }
}

async function shot(name: string, { settle = 1200, ...cut }: Cut = {}): Promise<void> {
  if (!name.includes(only)) return;
  await sleep(settle);
  const request = join(signalDir, `${name}.req`);
  writeFileSync(`${request}.tmp`, JSON.stringify(cut));
  renameSync(`${request}.tmp`, request);
  await until(`the picture ${name}`, () => existsSync(join(signalDir, `${name}.done`)) || undefined);
}

async function open(uri: vscode.Uri, line = 0, character = 0): Promise<vscode.TextEditor> {
  const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  editor.selection = new vscode.Selection(line, character, line, character);
  return editor;
}

async function type(editor: vscode.TextEditor, text: string): Promise<void> {
  await editor.edit((edit) => edit.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), text));
  const end = editor.document.positionAt(editor.document.getText().length);
  editor.selection = new vscode.Selection(end, end);
}

async function cleanUp(): Promise<void> {
  await pressEscape();
  await cmd("workbench.action.closeQuickOpen");
  await cmd("notifications.clearAll");
  await cmd("hideSuggestWidget");
  await cmd("closeParameterHints");
  await cmd("workbench.action.files.revert");
  await cmd("workbench.action.closeAllEditors");
  await cmd("workbench.action.closePanel");
  await cmd("workbench.action.closeSidebar");
  await sleep(300);
}

const problemIn = (uri: vscode.Uri, code: string): Promise<true> => until(`${code} in ${uri.fsPath}`, () => vscode.languages.getDiagnostics(uri).some((d) => d.code === code) || undefined);

async function quickFixShot(name: string, uri: vscode.Uri, code: string, at: [number, number]): Promise<void> {
  await open(uri, ...at);
  await problemIn(uri, code);
  await cmd("editor.action.quickFix");
  await shot(name, { crop: [TABS, ".action-widget"], margin: 6, width: 760, settle: 1500 });
}

async function suggestShot(name: string, uri: vscode.Uri, text: string): Promise<void> {
  await type(await open(uri), text);
  await cmd("editor.action.triggerSuggest");
  await shot(name, { crop: [TABS, ".suggest-widget.visible"], margin: 6, width: 860, settle: 2000 });
}

async function hoverShot(name: string, uri: vscode.Uri, at: [number, number]): Promise<void> {
  await open(uri, ...at);
  await sleep(1500);
  await cmd("editor.action.showHover");
  await shot(name, { crop: [TABS, ".monaco-hover:not(.hidden)"], margin: 6, width: 1000, settle: 2000 });
}

/** Most pages do not use the whole width of a wide window. */
const PAGE_WIDTH = 920;

/** Opens a page of the extension, and takes it. */
async function pageShot(name: string, command: string, args: unknown[] = [], cut: Cut = {}): Promise<void> {
  void cmd(command, ...args);
  await shot(name, { crop: [EDITOR], settle: 3000, ...cut });
}

/** Opens the rows of the CPQ Explorer one below the other. */
async function expand(...rows: string[]): Promise<void> {
  await cmd("argano.bml.explorer.focus");
  await until("the other lists to close", closeOtherLists);
  for (const row of rows) await until(`row ${row}`, () => clickRow(row, "expand"));
}

const scrollTo = (selector: string): Promise<true | undefined> => inWebview(selector, `doc.querySelector(${JSON.stringify(selector)}).closest("section, .part, details, div").scrollIntoView()`);

async function savePassword(): Promise<void> {
  await cmd("argano.bml.manageEnvironments", PLACE);
  await until("the connection form", async () => {
    if (await inWebview('[data-field="password"]', `doc.querySelector('[data-field="password"]').value = "made-up"`)) return true;
    await inWebview('[data-action="editConnection"]', `doc.querySelector('[data-action="editConnection"]').click()`);
    return undefined;
  });
  await clickInPage('[data-action="saveEnvironment"]');
  await until("the setup steps", () => inWebview('[data-action="runAllSteps"]', ""));
}

async function commandShots(): Promise<void> {
  await cmd("workbench.action.quickOpen", ">Extensions: Install from VSIX");
  await shot("install-from-vsix", { crop: [QUICK_INPUT], margin: 10 });
  await cmd("workbench.action.closeQuickOpen");
  await open(library("caller"));
  await cmd("workbench.action.quickOpen", ">BML:");
  await shot("command-palette", { crop: [QUICK_INPUT], margin: 10 });
}

async function editorShots(): Promise<void> {
  await open(library("caller"));
  await shot("inlay-hints", { crop: [EDITOR], width: 640, height: 130, settle: 2500 });
  await shot("editor-title-buttons", { crop: [EDITOR], height: 130 });
  await shot("bottom-bar", { crop: [BOTTOM_BAR] });
  await open(library("helper"));
  await shot("codelens", { crop: [EDITOR], width: 640, height: 130, settle: 2500 });
}

async function environmentShots(): Promise<void> {
  await cmd("argano.bml.manageEnvironments", PLACE);
  await shot("environments", { crop: [EDITOR], width: PAGE_WIDTH, settle: 2500 });
  await scrollTo('[data-action="runAllSteps"]');
  await shot("setup-steps", { crop: [EDITOR], width: PAGE_WIDTH });
  await inWebview('[data-action="editProcesses"]', `doc.querySelector('[data-action="editProcesses"]').click()`);
  await until("the list of processes", () => inWebview("#process-choices", `doc.querySelector("#process-choices").closest("section").scrollIntoView()`));
  await shot("choose-processes", { crop: [EDITOR], width: PAGE_WIDTH, height: 460, settle: 1500 });
  await cmd("workbench.action.closeAllEditors");
  await cmd("argano.bml.manageEnvironments", PLACE);
  await until("the add button", () => inWebview('[data-action="startAdd"]', `doc.querySelector('[data-action="startAdd"]').click()`));
  await shot("add-environment", { crop: [EDITOR], width: PAGE_WIDTH, height: 580, settle: 1500 });
}

async function explorerShots(): Promise<void> {
  await cmd("argano.bml.openExplorer");
  await expand("Acme", "DEV", "BML", "Util Libraries");
  await shot("explorer", { crop: [SIDE_BAR] });
  await cmd("argano.bml.explorer.focus");
  await shot("explorer-title", { crop: [SIDE_BAR], height: 110 });
  await open(commerce("pricing"));
  await cmd("argano.bml.editMetadata");
  await shot("window", { settle: 2500 });
  await clickRow("Util Libraries", "click");
}

async function operationsShot(): Promise<void> {
  await cmd("argano.bml.openExplorer");
  await expand("Acme", "DEV", "BML", "Commerce");
  await until("the menu of the process", () => clickRow("Quote (oraclecpqo)", "menu"));
  await until("Commerce Operations", () => pointAt(".monaco-menu .action-item", "Commerce Operations", true));
  await shot("commerce-operations", { crop: [SIDE_BAR, MENU], width: 820 });
  await pressEscape();
  await pressEscape();
  await clickRow("Commerce", "click");
}

async function tasksShot(): Promise<void> {
  await cmd("argano.bml.openExplorer");
  await expand("Acme", "DEV");
  await until("Tasks", () => clickRow("Tasks", "click"));
  await until("the page", () => isInPage("#search", "true"));
  await cmd("workbench.action.closeSidebar");
  await clickInPage("#search");
  await until("the export", () => inWebview('[data-act="openTask"][data-key="t42"]', `doc.querySelector('[data-act="openTask"][data-key="t42"]').click()`));
  await until("its file", () => inWebview('[data-act="showFile"][data-key="t42"]', `doc.querySelector('[data-act="showFile"][data-key="t42"]').click()`));
  await until("the text", () => inWebview("pre.file", `[...doc.querySelectorAll("h2")].find((h) => h.textContent === "Tasks").scrollIntoView()`));
  await shot("tasks", { crop: [EDITOR], settle: 2000 });
}

/** Without the ring of the keyboard focus around the tab. */
const chooseTab = (name: string): Promise<unknown> => until(`the tab ${name}`, () => inWebview(`[data-tab="${name}"]`, `const tab = doc.querySelector('[data-tab="${name}"]'); tab.click(); tab.blur()`));

/** Opens the Script panel of a script on one of its tabs. */
async function openTab(script: vscode.Uri, tab: string): Promise<void> {
  await cmd("argano.bml.openExplorerScript", script);
  await chooseTab(tab);
}

async function panelShots(): Promise<void> {
  const script = library("report");
  await openTab(script, "cpq");
  await cmd("argano.bml.prePublishCheck", script);
  await cmd("argano.bml.validateOnServer", script);
  await until("the results", () => inWebview('[data-tab="cpq"]', `if (!doc.body.textContent.includes("Pre-Publish Check: ")) return ""; [...doc.querySelectorAll("h2")].find((h) => h.textContent === "Options").scrollIntoView()`));
  await cmd("workbench.action.closePanel");
  await cmd("notifications.clearAll");
  await shot("script-panel-cpq", { crop: [EDITOR] });
  // The line that joins text.
  await vscode.window.showTextDocument(script, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(2, 3, 2, 3) });
  await chooseTab("code");
  await shot("script-panel-code", { crop: [EDITOR] });
}

/** Answers every question of a command with its first button. */
async function agreeing(run: () => Thenable<unknown>): Promise<unknown> {
  const { showWarningMessage } = vscode.window;
  Object.assign(vscode.window, { showWarningMessage: async (_text: string, ...rest: unknown[]) => rest.find((button) => typeof button === "string") });
  try {
    return await run();
  } finally {
    Object.assign(vscode.window, { showWarningMessage });
  }
}

/** After the other pictures, because it adds a script that names groups, and then other users on CPQ. */
async function usersShots(): Promise<void> {
  const openPage = (target: object): void => void cmd("argano.bml.showUsersAndGroups", { ...PLACE, target });
  const script = library("approval").fsPath;
  mkdirSync(dirname(script), { recursive: true });
  writeFileSync(script, APPROVAL_CODE);
  openPage({ tab: "users", filters: {} });
  await until("the users", () => isInPage("#users-table tbody tr", "true"));
  await sleep(3000);
  // The list is below the numbers and the filters.
  await inWebview("#users-summary", `doc.querySelector("#users-summary").scrollIntoView()`);
  await shot("users-and-groups", { crop: [EDITOR] });
  openPage({ tab: "groups", filters: {} });
  await clickInPage(`#groups-table [data-act="openGroup"][data-key*="${PICTURED.group}"]`);
  await until("the access of the group", () => isInPage("#groups-segments details", "true"));
  await shot("user-group", { crop: [EDITOR], settle: 2500 });
  changePeople(people);
  await cmd("argano.bml.getUsersAndGroups", PLACE);
  await until("the changes", () => isInPage("#changes-list tbody tr", "true"));
  await cmd("notifications.clearAll");
  await shot("user-changes", { crop: [EDITOR], settle: 2500 });
  await editShots(openPage);
}

async function editShots(openPage: (target: object) => void): Promise<void> {
  for (const [name, act] of [["edit-user", "editUser"], ["create-user", "createSimilarUser"]]) {
    openPage({ tab: "users", filters: {} });
    await clickInPage(`#users-table [data-act="openUser"][data-key*="${PICTURED.user}"]`);
    await until(`the button ${act}`, () => inWebview(`#users-details [data-act="${act}"]:enabled`, `doc.querySelector('#users-details [data-act="${act}"]').click()`));
    await until("the form", () => isInPage("#form [data-field]", "true"));
    await shot(name, { crop: [EDITOR], settle: 2500 });
  }
}

/** Last, because it changes a script: the version of the user is stored by a revert, whose question is answered here. */
async function versionsShot(): Promise<void> {
  const script = library("report");
  await agreeing(() => cmd("argano.bml.revertToFetched", script));
  await openTab(script, "versions");
  await until("a version", () => inWebview('[data-version="toggle"]', `doc.querySelector('[data-version="toggle"]').click()`));
  await cmd("notifications.clearAll");
  await shot("script-panel-versions", { crop: [EDITOR], settle: 2000 });
}

/** A list of the side bar; the CPQ Explorer is the first one. */
const listAt = (position: number): string => `.part.sidebar .split-view-view:nth-child(${position}) .pane`;

async function listShots(): Promise<void> {
  await open(library("caller"));
  await problemIn(library("caller"), "unresolved-library");
  await cmd("argano.bml.currentFileProblems.focus");
  await shot("current-file-problems", { crop: [listAt(2)], settle: 1500 });
  await cmd("argano.bml.topics.focus");
  await shot("bml-topics", { crop: [listAt(3)], settle: 1500 });
}

async function allCodeShots(): Promise<void> {
  await cmd("argano.bml.getAllCode", { ...PLACE, processVarName: "oraclecpqo" });
  await cmd("argano.bml.openExplorer");
  await expand("Acme", "DEV", "BML", "Global BML Workspace", "All Code [WIP]");
  await shot("all-code", { crop: [SIDE_BAR] });
  await cmd("workbench.action.closeSidebar");
  await openTab(vscode.Uri.file(join(site, "all-code/Commerce Process/Quote/Access Rule Action/Hide Discount.bml")), "metadata");
  await cmd("notifications.clearAll");
  await shot("script-details", { crop: [EDITOR], settle: 3000 });
}

async function savedSearchShot(): Promise<void> {
  void cmd("argano.bml.searchCode", PLACE);
  const texts = { name: "Old discount attribute", description: "Scripts that still use discount_t.", all: "discount_t", callToAction: "Replace the old attribute in every script below, then validate and deploy it." };
  const fill = Object.entries(texts).map(([id, text]) => `doc.querySelector("#${id}").value = ${JSON.stringify(text)}`).join("; ");
  await until("the search form", () => inWebview("#all", `${fill}; doc.querySelector("[data-from]").value = "discount_t"; doc.querySelector("[data-to]").value = "netDiscount_t"; doc.querySelector("#all").dispatchEvent(new Event("input", { bubbles: true })); doc.querySelector("form").requestSubmit()`));
  await until("the results", () => inWebview("#after:not([hidden])", `doc.querySelector('[data-fold="save"] > summary').click(); doc.querySelector('[data-action="save"]').click()`));
  await until("the saved search", () => isInPage("#dirty", 'doc.querySelector("#dirty").textContent === "Saved"'));
  await inWebview("#after", `doc.querySelector("#after").scrollIntoView({ block: "center" })`);
  await shot("saved-searches", { crop: [EDITOR], settle: 1500 });
  await inWebview("#request", `doc.querySelector('[data-fold="document"] > summary').click(); doc.querySelector("#request").scrollIntoView()`);
  await shot("call-to-action", { crop: [EDITOR], settle: 1500 });
}

async function searchShot(): Promise<void> {
  void cmd("argano.bml.searchCode", PLACE);
  await until("the search form", () => inWebview("#all", `const box = doc.querySelector("#all"); box.value = "return"; box.dispatchEvent(new Event("input", { bubbles: true })); doc.querySelector("button.primary").click()`));
  await shot("bml-search", { crop: [EDITOR], settle: 4000 });
  await inWebview("textarea", `[...doc.querySelectorAll("h2")].find((h) => h.textContent === "Results").scrollIntoView()`);
  await shot("bml-search-results", { crop: [EDITOR], settle: 1500 });
}

/** A colleague changed this script on CPQ, and it is changed here too. */
async function conflictShot(): Promise<void> {
  void cmd("argano.bml.resolveConflicts", { kind: "script", path: library("shipping").fsPath });
  await shot("conflict", { crop: [EDITOR], height: 420, settle: 4000 });
}

const scriptRow = (name: string): object => ({ kind: "script", path: library(name).fsPath });

async function updateShots(): Promise<void> {
  const takeAway = offerVersion("0.2.0");
  try {
    void cmd("argano.bml.checkForUpdates");
    await shot("update-notice", { crop: [".notifications-toasts"], settle: 2500 });
    await until("the message about a new version", () => clickInMessage("Install Update"));
    await shot("update-page", { crop: [EDITOR], settle: 3000, width: PAGE_WIDTH });
  } finally {
    takeAway();
  }
}

/** Every state, in order, with the pictures it gives. Each one starts with an empty window. */
const STATES: [names: string[], show: () => Promise<void>][] = [
  [["install-from-vsix", "command-palette"], commandShots],
  [["diagnostics"], async () => { await open(library("caller")); await problemIn(library("caller"), "unresolved-library"); await cmd("workbench.actions.view.problems"); await shot("diagnostics", { crop: [EDITOR, PANEL] }); }],
  [["quick-fix"], () => quickFixShot("quick-fix", library("calc"), "undefined-variable", [0, 8])],
  [["attribute-quick-fix"], () => quickFixShot("attribute-quick-fix", commerce("calc"), "undefined-attribute", [0, 8])],
  [["string-concat-fix"], () => quickFixShot("string-concat-fix", library("report"), "string-concat-in-loop", [2, 4])],
  [["print-quick-fix"], () => quickFixShot("print-quick-fix", library("report"), "print-statement", [4, 2])],
  [["completion"], () => suggestShot("completion", library("calc"), "return util.")],
  [["attribute-completion"], () => suggestShot("attribute-completion", commerce("calc"), "total = netP")],
  [["signature-help"], async () => { await type(await open(library("calc")), "\n\n\n\n\n\nreturn replace("); await cmd("editor.action.triggerParameterHints"); await shot("signature-help", { crop: [TABS, ".parameter-hints-widget.visible", ".part.editor .cursors-layer .cursor"], margin: 6, width: 860, settle: 1500 }); }],
  [["hover"], () => hoverShot("hover", library("caller"), [0, 11])],
  [["attribute-hover"], () => hoverShot("attribute-hover", commerce("calc"), [0, 10])],
  [["data-table-hover"], () => hoverShot("data-table-hover", library("rates"), [0, 38])],
  [["codelens", "inlay-hints", "editor-title-buttons", "bottom-bar"], editorShots],
  [["status-bar-prod"], async () => { await open(library("helper", "PROD")); await shot("status-bar-prod", { crop: [BOTTOM_BAR], settle: 1500 }); }],
  [["bml-ignore"], async () => { await open(library("legacy"), 2, 0); await problemIn(library("legacy"), "undefined-variable"); await shot("bml-ignore", { crop: [EDITOR], width: 760, height: 160, settle: 1500 }); }],
  [["context-menu"], async () => { await open(library("caller"), 0, 5); await cmd("editor.action.showContextMenu"); await until("the BML menu", () => pointAt(".monaco-menu .action-item", "BML")); await shot("context-menu", { crop: [EDITOR], width: 900 }); }],
  [["pre-publish-check"], async () => { await open(library("report")); await cmd("workbench.panel.output.focus"); await cmd("workbench.output.action.clearOutput"); void cmd("argano.bml.prePublishCheck"); await shot("pre-publish-check", { crop: [EDITOR, PANEL], settle: 3000 }); }],
  [["insert-example"], async () => { await open(library("caller")); void cmd("argano.bml.insertExample"); await shot("insert-example", { crop: [QUICK_INPUT], margin: 10, settle: 1500 }); }],
  [["new-library"], () => pageShot("new-library", "argano.bml.newLibrary", [PLACE], { width: PAGE_WIDTH })],
  [["metadata-panel"], async () => { await open(commerce("pricing")); await pageShot("metadata-panel", "argano.bml.editMetadata"); }],
  [["attributes-panel"], () => pageShot("attributes-panel", "argano.bml.openAttributesPanel", [{ kind: "group", groupKind: "commerceAttributes", ...PLACE }])],
  [["config-attributes"], () => pageShot("config-attributes", "argano.bml.openConfigAttributes", [{ ...PLACE, configPath: ["pumps", "industrial", "ip200"] }])],
  [["data-table"], () => pageShot("data-table", "argano.bml.openDataTable", [{ customer: "Acme", environmentName: "DEV", envPath: site, tableName: "Pricing_Lookup" }], { width: PAGE_WIDTH })],
  [["function-docs"], () => pageShot("function-docs", "argano.bml.openFunctionDoc", [{ fn: "replace" }], { width: PAGE_WIDTH })],
  [["legend"], () => pageShot("legend", "argano.bml.showLegend", [], { width: PAGE_WIDTH })],
  [["script-review"], async () => { await open(library("margin")); await pageShot("script-review", "argano.bml.showLastReview"); }],
  [["compare"], () => pageShot("compare", "argano.bml.compareSelected", [scriptRow("rates"), [scriptRow("rates"), scriptRow("margin")]], { height: 420 })],
  [["update-notice", "update-page"], updateShots],
  [["guides"], () => pageShot("guides", "argano.bml.openGuidePage", ["how-to/validate", ""])],
  [["settings"], () => pageShot("settings", "workbench.action.openSettings", ["argano.bml"])],
  [["environments", "setup-steps", "choose-processes", "add-environment"], environmentShots],
  [["skipped-checks"], () => pageShot("skipped-checks", "argano.bml.showSkippedChecks", [PLACE], { settle: 4000, width: PAGE_WIDTH, height: 440 })],
  [["tasks"], tasksShot],
  [["commerce-operations"], operationsShot],
  [["explorer", "explorer-title", "window"], explorerShots],
  [["current-file-problems", "bml-topics"], listShots],
  [["all-code", "script-details"], allCodeShots],
  [["bml-search", "bml-search-results"], searchShot],
  [["saved-searches", "call-to-action"], savedSearchShot],
  [["conflict"], conflictShot],
  [["script-panel-cpq", "script-panel-code"], panelShots],
  [["users-and-groups", "user-group", "user-changes", "edit-user", "create-user"], usersShots],
  [["script-panel-versions"], versionsShot],
];

/** As after the first setup steps: the scripts have a status, and the pages know where names are used. */
async function setUp(): Promise<void> {
  await savePassword();
  for (const step of ["downloadEnvironment", "analyzeCode", "getUsersAndGroups"]) {
    const isDone = await Promise.race([agreeing(() => cmd(`argano.bml.${step}`, { customer: "Acme", customerName: "Acme", environmentName: "DEV" })), sleep(30_000)]);
    if (isDone !== true) throw new Error(`${step} did not finish, so the pictures would show the wrong state`);
  }
  const changed = library("report").fsPath;
  writeFileSync(changed, readFileSync(changed, "utf8").replace("done", "ready"));
}

export async function run(): Promise<void> {
  answerForAcme(site, people);
  await vscode.extensions.getExtension("argano.argano-oracle-cpq-bml")?.activate();
  await cmd("workbench.action.closeAuxiliaryBar");
  void cmd("argano.bml.getStarted");
  await shot("get-started", { crop: [".notifications-toasts"], settle: 3000 });
  await setUp();
  const failed: string[] = [];
  for (const [names, show] of STATES.filter(([all]) => all.some((name) => name.includes(only)))) {
    await cleanUp();
    try {
      await show();
    } catch (error) {
      failed.push(`${names.join(", ")}: ${String(error)}`);
    }
  }
  if (failed.length > 0) throw new Error(failed.join("\n"));
}
