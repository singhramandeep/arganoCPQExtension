// Leads users to the CPQ Explorer: opens it with a workspace that has an environment, and says once that it exists.

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { ENV_MARKER } from "../shared/environments.ts";
import { HINT_SHOWN_KEY, isHintDue } from "../shared/explorer-guide.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { registerCommand } from "./register-command.ts";
import type { State } from "./steady-state.ts";

const isOn = (): boolean => vscode.workspace.getConfiguration("argano.bml").get<boolean>("guideToExplorer", true);

/** Whether the folder of a configured environment is in this workspace. A file search would miss the marker, because it is hidden. */
export function hasEnvironmentFolder(service: Pick<EnvironmentService, "customers" | "environmentFolder">): boolean {
  return service.customers().some((customer) =>
    customer.environments.some((environment) => {
      const folder = service.environmentFolder(customer.name, environment.name);
      return folder !== null && existsSync(join(folder, ENV_MARKER));
    }),
  );
}

/** The keyboard goes back to the script, when one is open. */
async function openAtStart(): Promise<void> {
  const hasEditor = vscode.window.activeTextEditor !== undefined;
  await vscode.commands.executeCommand("argano.bml.openExplorer");
  if (hasEditor) await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
}

export interface GuideDeps {
  service: Pick<EnvironmentService, "customers" | "environmentFolder" | "detect">;
  state: State;
  explorer: Pick<vscode.TreeView<unknown>, "visible">;
}

export function registerExplorerGuide(context: vscode.ExtensionContext, { service, state, explorer }: GuideDeps): void {
  const hint = async (editor: vscode.TextEditor | undefined): Promise<void> => {
    const uri = editor?.document.uri;
    if (uri === undefined || uri.scheme !== "file" || !isBmlPath(uri.fsPath)) return;
    const wasShown = state.get<boolean>(HINT_SHOWN_KEY, false);
    if (!isHintDue({ isOn: isOn(), wasShown, isInEnvironment: service.detect(uri.fsPath) !== null, isExplorerVisible: explorer.visible })) return;
    await state.update(HINT_SHOWN_KEY, true);
    const show = "Show in CPQ Explorer";
    const answer = await vscode.window.showInformationMessage("This script is also in the CPQ Explorer, with its status, Save, Deploy, Conflicts and Search.", show);
    if (answer === show) await vscode.commands.executeCommand("argano.bml.openInExplorer", uri);
  };
  context.subscriptions.push(
    registerCommand("argano.bml.openExplorer", () => vscode.commands.executeCommand("argano.bml.explorer.focus")),
    vscode.window.onDidChangeActiveTextEditor((editor) => void hint(editor)),
  );
  if (isOn() && !explorer.visible && hasEnvironmentFolder(service)) void openAtStart();
}
