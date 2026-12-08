// Runs inside the VS Code extension host (see scripts/screenshots.mjs). Puts VS Code into each state the guide shows
// and asks the outer script to capture the window.

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

async function settingsShot(): Promise<void> {
  await cmd("workbench.action.openSettings", "argano.bml");
  await shot("settings", 2000);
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
  await prompt("new-library", "argano.bml.newLibrary");
  await open(library("DEV", "caller"));
  await prompt("insert-example", "argano.bml.insertExample");
  await settingsShot();
}
