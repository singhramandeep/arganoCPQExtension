// "BML: Show Skipped Checks" - one page per environment with its Ignored warnings and Unverified variables.
// The language server makes the list, because it has the unsaved text of open editors. The page stays on this PC.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { environmentFolderName } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { SKIPPED_CHECKS_REQUEST } from "../../shared/skipped-checks.ts";
import type { SkippedChecks, SkippedChecksParams } from "../../shared/skipped-checks.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { openScriptAtLine } from "../open-script.ts";
import { skippedChecksHtml } from "../webviews/skipped-checks-html.ts";
import { pickEnvironment, resolveSelectedEnvironment } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

/** An environment row of the Argano CPQ Explorer. */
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

function targetOf({ customer, environment }: SelectedEnvironment, service: EnvironmentService): Target | null {
  const place = { customer, environment: environment.name, type: environment.type };
  const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  const byConvention = folders.map((f) => join(f, environmentFolderName(customer), environmentFolderName(environment.name))).find((f) => existsSync(f));
  if (byConvention !== undefined) return { folder: byConvention, place };
  // The open folder can also be the environment's own folder, or one inside it.
  const opened = folders.map((f) => join(f, "any")).find((path) => {
    const found = service.placeOf(path);
    return found?.customer === customer && found.environment === environment.name;
  });
  const folder = opened === undefined ? null : service.folderOf(opened);
  return folder === null ? null : { folder, place };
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
  const target = targetOf(selected, service);
  if (target === null) void vscode.window.showWarningMessage(`There is no code of ${selected.customer} / ${selected.environment.name} in the open folder. Download it in BML: Manage Customer Environments first.`);
  return target;
}

interface PageMessage {
  type?: unknown;
  path?: unknown;
  line?: unknown;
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
      void vscode.window.showErrorMessage("Could not list the skipped checks. See Output > Argano BML for details, then try again.");
      return null;
    }
  };

  const open = ({ folder, place }: Target, first: SkippedChecks): void => {
    const panel = vscode.window.createWebviewPanel("argano.bml.skippedChecks", `Skipped checks: ${place.customer} / ${place.environment}`, vscode.ViewColumn.Beside, { enableScripts: true });
    let shown = first;
    let isClosed = false;
    const draw = (): void => {
      if (isClosed) return;
      // The environment's type can change in the settings while the page is open.
      const type = service.findEnvironment(place.customer, place.environment)?.environment.type ?? place.type;
      panel.webview.html = skippedChecksHtml({ checks: shown, place: { ...place, type }, nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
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
      else if (message.type === "openScript" && typeof message.path === "string") await openScriptAtLine(folder, message.path, typeof message.line === "number" ? message.line : 1, output);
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

  context.subscriptions.push(vscode.commands.registerCommand("argano.bml.showSkippedChecks", show), { dispose: () => pages.forEach(({ panel }) => panel.dispose()) });
}
