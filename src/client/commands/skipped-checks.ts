// "BML: Show Skipped Checks" - one page per environment with its Ignored warnings and Unverified variables.
// The language server makes the list, because it has the unsaved text of open editors. The page stays on this PC. Its actions
// change one comment in the editor and never save.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import * as vscode from "vscode";
import { environmentLabel, placeFor, placeLabel } from "../../shared/environment-tags.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { SKIPPED_CHECKS_REQUEST } from "../../shared/skipped-checks.ts";
import type { SkippedChecks, SkippedChecksParams } from "../../shared/skipped-checks.ts";
import { removeIgnoredRule, removeVerifyComment } from "../../shared/skipped-checks-edit.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { openScriptAtLine } from "../open-script.ts";
import { registerCommand } from "../register-command.ts";
import { skippedChecksHtml } from "../webviews/skipped-checks-html.ts";
import { pickEnvironment, resolveSelectedEnvironment } from "../choose-environment.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

/** An environment row of the CPQ Explorer. */
export interface EnvironmentRow {
  customerName?: string;
  environmentName?: string;
}

interface SkippedChecksDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  /** The language client. It waits until the server has started. */
  server: { sendRequest(method: string, params: SkippedChecksParams): Promise<SkippedChecks> };
}

interface Target {
  folder: string;
  place: EnvironmentPlace;
}

/** The clicked environment, else the one of the active script, else the one the user picks. */
async function chooseTarget({ service, output }: SkippedChecksDeps, row: EnvironmentRow | undefined): Promise<Target | null> {
  if (row === undefined) {
    const active = vscode.window.activeTextEditor?.document.uri.fsPath;
    const folder = active !== undefined && isBmlPath(active) ? service.folderOf(active) : null;
    const place = active === undefined ? null : service.placeOf(active);
    if (folder !== null && place !== null) return { folder, place };
  }
  const selected = row === undefined
    ? await pickEnvironment(service, "Choose the environment to show the skipped checks of")
    : await resolveSelectedEnvironment(service, output, { customer: row.customerName, environmentName: row.environmentName });
  if (selected === null) return null;
  const { customer, environment } = selected;
  const folder = service.environmentFolder(customer, environment.name);
  if (folder !== null) return { folder, place: placeFor(customer, environment) };
  void showWarningMessage(`There is no code of ${environmentLabel(customer, environment)} in the open folder. Download it in BML: Manage Customer Environments first.`);
  return null;
}

interface PageMessage {
  type?: unknown;
  path?: unknown;
  line?: unknown;
  /** The text of the line as the page shows it. */
  text?: unknown;
  rule?: unknown;
}

/** Takes one comment out of the script, in the editor only, so the user can undo it. Nothing happens when the line is not the one on the page any more. */
async function editComment(folder: string, { type, path, line, text, rule }: PageMessage, output: vscode.OutputChannel): Promise<void> {
  if (typeof path !== "string" || typeof line !== "number" || typeof text !== "string") return;
  const editor = await openScriptAtLine(folder, path, line, output, { preserveFocus: true });
  if (editor === undefined) return;
  const { document } = editor;
  const source = document.getText();
  const isSameLine = source.split("\n")[line - 1]?.trim() === text;
  const change = !isSameLine ? null : type === "verify" ? removeVerifyComment(source, line) : removeIgnoredRule(source, line, String(rule));
  if (change === null) return void vscode.window.showInformationMessage("This line has changed, so nothing was removed. The page now shows the current text.");
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)), change.newText);
  if (!(await vscode.workspace.applyEdit(edit))) void showErrorMessage("The comment could not be removed. Remove it in the editor.");
}

export function registerSkippedChecks(context: vscode.ExtensionContext, deps: SkippedChecksDeps): void {
  const { service, output, server } = deps;
  /** The open pages by environment folder, with what makes each one read the scripts again. */
  const pages = new Map<string, { panel: vscode.WebviewPanel; refresh: () => Promise<void> }>();

  const read = async (folder: string): Promise<SkippedChecks | null> => {
    try {
      return await server.sendRequest(SKIPPED_CHECKS_REQUEST, { folder });
    } catch (error) {
      log(output, `Could not list the skipped checks of ${folder}`, error);
      void showErrorMessage("Could not list the skipped checks. See Output > Oracle CPQ BML Workbench for details, then try again.");
      return null;
    }
  };

  const open = ({ folder, place }: Target, first: SkippedChecks): void => {
    const panel = vscode.window.createWebviewPanel("argano.bml.skippedChecks", `Skipped checks: ${placeLabel(place)}`, vscode.ViewColumn.Beside, PAGE_OPTIONS);
    let shown = first;
    let isClosed = false;
    const draw = (): void => {
      if (isClosed) return;
      const now = service.placeNow(place);
      panel.title = `Skipped checks: ${placeLabel(now)}`;
      panel.webview.html = skippedChecksHtml({ checks: shown, place: now, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    const refresh = async (): Promise<void> => {
      shown = (await read(folder)) ?? shown;
      draw();
    };
    pages.set(folder, { panel, refresh });
    const settingChanges = vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && draw());
    panel.onDidDispose(() => {
      isClosed = true;
      pages.delete(folder);
      settingChanges.dispose();
    });
    panel.webview.onDidReceiveMessage(async (message: PageMessage) => {
      if (message.type === "refresh") await refresh();
      else if (message.type === "removeIgnore" || message.type === "verify") {
        await editComment(folder, message, output);
        await refresh();
      } else if (message.type === "openRulesFile" && shown.turnedOff.some((t) => t.path === message.path)) {
        // The path can be above the environment, so only the files on the page are opened.
        await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(join(folder, String(message.path))), vscode.ViewColumn.One);
      } else if (message.type === "openScript" && typeof message.path === "string") await openScriptAtLine(folder, message.path, typeof message.line === "number" ? message.line : 1, output);
    });
    draw();
  };

  const show = async (row?: EnvironmentRow): Promise<void> => {
    const target = await chooseTarget(deps, row);
    if (target === null) return;
    const before = pages.get(target.folder);
    if (before !== undefined) {
      before.panel.reveal();
      await before.refresh();
      return;
    }
    const checks = await read(target.folder);
    // A second click while the first one was reading must not open a second page.
    if (checks === null || pages.has(target.folder)) return;
    open(target, checks);
  };

  context.subscriptions.push(registerCommand("argano.bml.showSkippedChecks", show), { dispose: () => pages.forEach(({ panel }) => panel.dispose()) });
}
