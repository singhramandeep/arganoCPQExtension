// Language status next to the BML label, plus a one-time prompt for a loose script.

import { environmentTitle } from "../shared/environment-tags.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import * as vscode from "vscode";
import { languageStatusFor, MOVE_TO_LIBRARY_COMMAND } from "../shared/language-status.ts";
import type { LanguageStatusInput } from "../shared/language-status.ts";
import { classifyScriptFile } from "../shared/pathing.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { onDidChangeRulesFiles } from "./rules-files.ts";
import { scriptRules } from "./script-rules.ts";

const MOVE_BUTTON = "Move to CPQ Library";

function statusInput(path: string, isLeftOut: boolean, service: EnvironmentService): LanguageStatusInput {
  if (classifyScriptFile(path) === null) return { placement: "loose", isLeftOut };
  const detected = service.detect(path);
  if (detected === null) return { placement: "script", customer: "CPQ", environment: "not configured", prod: false, isLeftOut };
  return {
    placement: "script",
    customer: detected.customer.name,
    environment: environmentTitle(detected.environment),
    prod: detected.environment.type === "prod",
    isLeftOut,
  };
}

function severityFor(input: LanguageStatusInput): vscode.LanguageStatusSeverity {
  if (input.placement === "loose") return vscode.LanguageStatusSeverity.Warning;
  return input.prod ? vscode.LanguageStatusSeverity.Error : vscode.LanguageStatusSeverity.Information;
}

async function promptLooseScript(path: string, uri: vscode.Uri, prompted: Set<string>): Promise<void> {
  if (prompted.has(path) || workspaceScriptOf(path) !== null || !vscode.workspace.getConfiguration("argano.bml").get("showOutsideLibraryPrompt", true)) return;
  prompted.add(path);
  const choice = await showWarningMessage(
    "This BML file is outside a Util library or Commerce library. Move it into an existing customer environment.",
    { modal: true, detail: "To turn this message off, clear the setting argano.bml.showOutsideLibraryPrompt." },
    MOVE_BUTTON,
  );
  if (choice === MOVE_BUTTON) await vscode.commands.executeCommand(MOVE_TO_LIBRARY_COMMAND, uri);
}

function applyStatus(item: vscode.LanguageStatusItem, editor: vscode.TextEditor, service: EnvironmentService, output: vscode.OutputChannel, prompted: Set<string>): void {
  const { uri } = editor.document;
  const input = statusInput(uri.fsPath, uri.scheme === "file" && scriptRules(uri.fsPath, output).isLeftOut, service);
  const status = languageStatusFor(input);
  item.text = status.text;
  item.severity = severityFor(input);
  item.command = {
    title: status.text,
    command: status.command,
    arguments: input.placement === "loose" ? [editor.document.uri] : [],
  };
  if (input.placement === "loose" && editor.document.uri.scheme === "file") void promptLooseScript(editor.document.uri.fsPath, editor.document.uri, prompted);
}

export function registerLanguageStatus(context: vscode.ExtensionContext, service: EnvironmentService, output: vscode.OutputChannel): void {
  const item = vscode.languages.createLanguageStatusItem("argano.bml.place", { language: "bml" });
  item.name = "Oracle CPQ BML Workbench";
  const prompted = new Set<string>();
  const refresh = (): void => {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined || editor.document.languageId !== "bml") return;
    applyStatus(item, editor, service, output, prompted);
  };
  context.subscriptions.push(
    item,
    vscode.window.onDidChangeActiveTextEditor(refresh),
    onDidChangeRulesFiles(refresh),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("argano.bml.customers")) refresh();
    }),
  );
  refresh();
}
