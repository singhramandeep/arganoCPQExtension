// Runs inside the VS Code extension host (see scripts/screenshots.mjs). Puts VS Code into each state the guide shows
// and asks the outer script to capture the window.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";

const signalDir = process.env.BML_SHOT_DIR ?? "";
const workspaceRoot = process.env.BML_SHOT_WORKSPACE ?? "";
const library = (env: string, name: string): vscode.Uri => vscode.Uri.file(join(workspaceRoot, "Acme", env, "developerTools", "bmlLibrary", name, `${name}.bml`));

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const cmd = (command: string, ...args: unknown[]): Thenable<unknown> => vscode.commands.executeCommand(command, ...args);

async function shot(name: string, settleMs = 1200): Promise<void> {
  await sleep(settleMs);
  writeFileSync(join(signalDir, `${name}.req`), "");
  const deadline = Date.now() + 30000;
  while (!existsSync(join(signalDir, `${name}.done`))) {
    if (Date.now() > deadline) throw new Error(`Screenshot ${name} was not taken`);
    await sleep(100);
  }
}

async function open(uri: vscode.Uri): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
}

async function type(editor: vscode.TextEditor, text: string): Promise<void> {
  await editor.edit((edit) => edit.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), text));
  const end = editor.document.positionAt(editor.document.getText().length);
  editor.selection = new vscode.Selection(end, end);
}

async function cleanUp(): Promise<void> {
  await cmd("workbench.action.closeQuickOpen");
  await cmd("notifications.clearAll");
  await cmd("hideSuggestWidget");
  await cmd("closeParameterHints");
  await cmd("workbench.action.files.revert");
  await cmd("workbench.action.closeAllEditors");
  await sleep(300);
}

async function waitForDiagnostics(uri: vscode.Uri, code: string): Promise<void> {
  const deadline = Date.now() + 20000;
  while (!vscode.languages.getDiagnostics(uri).some((d) => d.code === code)) {
    if (Date.now() > deadline) throw new Error(`No ${code} diagnostic for ${uri.fsPath}`);
    await sleep(200);
  }
}

async function quickPickShot(name: string, query: string): Promise<void> {
  await cmd("workbench.action.quickOpen", query);
  await shot(name, 800);
  await cleanUp();
}

async function prompt(name: string, command: string): Promise<void> {
  void cmd(command);
  await shot(name, 1500);
  await cleanUp();
}

async function attributesPanelShot(): Promise<void> {
  await cmd("argano.bml.openAttributesPanel", { kind: "group", groupKind: "commerceAttributes", customerName: "Acme", environmentName: "DEV" });
  await shot("attributes-panel", 2500);
  await cleanUp();
}

async function diagnosticsShot(): Promise<void> {
  const caller = library("DEV", "caller");
  await open(caller);
  await waitForDiagnostics(caller, "unresolved-library");
  await cmd("workbench.actions.view.problems");
  await shot("diagnostics");
  await cmd("workbench.action.closePanel");
  await cleanUp();
}

async function editingShots(): Promise<void> {
  const editor = await open(library("DEV", "calc"));
  await type(editor, "return util.");
  await cmd("editor.action.triggerSuggest");
  await shot("completion", 2000);
  await cleanUp();

  const signature = await open(library("DEV", "calc"));
  await type(signature, "return replace(");
  await cmd("editor.action.triggerParameterHints");
  await shot("signature-help", 2000);
  await cleanUp();

  const fix = await open(library("DEV", "calc"));
  await waitForDiagnostics(fix.document.uri, "undefined-variable");
  fix.selection = new vscode.Selection(0, 8, 0, 8);
  await cmd("editor.action.quickFix");
  await shot("quick-fix", 1500);
  await cleanUp();
}

async function hoverShot(): Promise<void> {
  const editor = await open(library("DEV", "caller"));
  editor.selection = new vscode.Selection(0, 11, 0, 11);
  await cmd("editor.action.showHover");
  await shot("hover", 2000);
  await cleanUp();
}

async function webviewShots(): Promise<void> {
  await open(library("DEV", "caller"));
  await cmd("argano.bml.editMetadata");
  await shot("metadata-editor", 2000);
  await cleanUp();
  await open(vscode.Uri.file(join(workspaceRoot, "Acme", "DEV", "commerceAndDocuments", "processDefinition", "oraclecpqo", "transaction", "libraries", "pricing", "pricing.bml")));
  await cmd("argano.bml.editMetadata");
  await shot("metadata-panel", 2500);
  await cleanUp();
  await cmd("argano.bml.manageEnvironments");
  await shot("environments", 2000);
  await cleanUp();
}

async function environmentShot(): Promise<void> {
  const prod = library("PROD", "helper");
  await open(prod);
  await shot("status-bar-prod", 1500);
  await cleanUp();
}

const commerceCalc = (): vscode.Uri =>
  vscode.Uri.file(join(workspaceRoot, "Acme", "DEV", "commerceAndDocuments", "processDefinition", "oraclecpqo", "transaction", "libraries", "calc", "calc.bml"));

async function attributeShots(): Promise<void> {
  const completion = await open(commerceCalc());
  await type(completion, "total = netP");
  await cmd("editor.action.triggerSuggest");
  await shot("attribute-completion", 2000);
  await cleanUp();

  const hover = await open(commerceCalc());
  hover.selection = new vscode.Selection(0, 10, 0, 10);
  await cmd("editor.action.showHover");
  await shot("attribute-hover", 2000);
  await cleanUp();

  const undeclared = await open(commerceCalc());
  await waitForDiagnostics(undeclared.document.uri, "undefined-attribute");
  await cmd("workbench.actions.view.problems");
  await shot("undeclared-attribute", 1500);
  await cmd("workbench.action.closePanel");
  await cleanUp();

  const fix = await open(commerceCalc());
  await waitForDiagnostics(fix.document.uri, "undefined-attribute");
  fix.selection = new vscode.Selection(0, 8, 0, 8);
  await cmd("editor.action.quickFix");
  await shot("attribute-quick-fix", 1500);
  await cleanUp();
}

async function inlayShot(): Promise<void> {
  await open(library("DEV", "caller"));
  await shot("inlay-hints", 2000);
  await cleanUp();
}

async function concatShots(): Promise<void> {
  const loop = await open(library("DEV", "report"));
  await waitForDiagnostics(loop.document.uri, "string-concat-in-loop");
  loop.selection = new vscode.Selection(2, 4, 2, 4);
  await cmd("editor.action.quickFix");
  await shot("string-concat-fix", 1500);
  await cleanUp();

  const printed = await open(library("DEV", "report"));
  await waitForDiagnostics(printed.document.uri, "print-statement");
  printed.selection = new vscode.Selection(4, 2, 4, 2);
  await cmd("editor.action.quickFix");
  await shot("print-quick-fix", 1500);
  await cleanUp();
}

async function prePublishShot(): Promise<void> {
  await open(library("DEV", "report"));
  void cmd("argano.bml.prePublishCheck");
  await shot("pre-publish-check", 2500);
  await cmd("workbench.action.closePanel");
  await cleanUp();
}

async function editorTitleShot(): Promise<void> {
  await open(library("DEV", "caller"));
  await shot("editor-title-buttons", 1000);
  await cleanUp();
}

async function dataTableHoverShot(): Promise<void> {
  const editor = await open(library("DEV", "rates"));
  editor.selection = new vscode.Selection(0, 38, 0, 38);
  await cmd("editor.action.showHover");
  await shot("data-table-hover", 2500);
  await cleanUp();
}

async function ignoreShot(): Promise<void> {
  const editor = await open(library("DEV", "legacy"));
  await waitForDiagnostics(editor.document.uri, "undefined-variable");
  editor.selection = new vscode.Selection(2, 0, 2, 0);
  await shot("bml-ignore", 1500);
  await cleanUp();
}

async function explorerShot(): Promise<void> {
  await open(library("DEV", "caller"));
  await cmd("workbench.view.extension.argano-cpq");
  await cmd("argano.bml.explorer.focus");
  await sleep(1000);
  await cmd("list.focusFirst");
  for (let step = 0; step < 4; step++) {
    await cmd("list.expand");
    await sleep(500);
    await cmd("list.focusDown");
  }
  await cmd("list.focusFirst");
  await shot("explorer", 2500);
  await cmd("workbench.action.closeSidebar");
  await cleanUp();
}

async function settingsShot(): Promise<void> {
  await cmd("workbench.action.openSettings", "argano.bml");
  await shot("settings", 2000);
  await cleanUp();
}

/** Adds its own script, and runs last, so that the script is not in the other pictures. */
async function skippedChecksShot(): Promise<void> {
  const margin = library("DEV", "margin").fsPath;
  mkdirSync(dirname(margin), { recursive: true });
  writeFileSync(margin.replace(/\.bml$/, "-meta.json"), JSON.stringify({ name: "margin", variableName: "margin", description: "Works out the margin.", libraryFunctions: [], returnType: "Float", parameters: [] }, null, 2));
  writeFileSync(margin, "cost = 10.0; //bml-ignore undefined-variable\ntotal = cost * rebate; //VERIFY_VARIABLE\nreturn total;\n");
  await sleep(3000);
  await cmd("argano.bml.showSkippedChecks", { customerName: "Acme", environmentName: "DEV" });
  await shot("skipped-checks", 2500);
  await cleanUp();
}

export async function run(): Promise<void> {
  await vscode.extensions.getExtension("argano.argano-oracle-cpq-bml")?.activate();
  await cmd("workbench.action.closeAuxiliaryBar");
  await cmd("workbench.action.closePanel");
  await quickPickShot("install-from-vsix", ">Extensions: Install from VSIX");
  await open(library("DEV", "caller"));
  await quickPickShot("command-palette", ">BML:");
  await diagnosticsShot();
  await editingShots();
  await hoverShot();
  await webviewShots();
  await environmentShot();
  await attributeShots();
  await inlayShot();
  await concatShots();
  await prePublishShot();
  await editorTitleShot();
  await prompt("new-library", "argano.bml.newLibrary");
  await attributesPanelShot();
  await open(library("DEV", "caller"));
  await prompt("insert-example", "argano.bml.insertExample");
  await dataTableHoverShot();
  await ignoreShot();
  await explorerShot();
  await prompt("get-started", "argano.bml.getStarted");
  await settingsShot();
  await skippedChecksShot();
}
