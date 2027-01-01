// Finds the CPQ server link of a script, and "BML: Open on CPQ Server", which opens it in the browser.

import * as vscode from "vscode";
import { scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "../shared/selected-processes.ts";
import { serverLink } from "../shared/server-link.ts";
import type { ServerLink } from "../shared/server-link.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import type { ValidationTracker } from "./validation-tracker.ts";

export interface ServerLinkDeps {
  service: EnvironmentService;
  tracker: ValidationTracker;
}

/** Null for a file that is not a library script of a configured environment, such as a loose `-meta.json`. */
export function serverLinkOf(target: ScriptTarget, { service, tracker }: ServerLinkDeps): ServerLink | null {
  if (scriptTargetOf(target.codePath) === null) return null;
  const detected = service.detect(target.codePath);
  return detected === null ? null : serverLink(detected.environment, target, tracker.serverPresenceOf(target.codePath));
}

/** `source` is a file from an editor or File Explorer menu, or a script row of the CPQ Explorer; else the active editor counts. */
export async function openOnServerCommand(deps: ServerLinkDeps, source?: vscode.Uri | { path?: string }): Promise<void> {
  const path = source === undefined ? vscode.window.activeTextEditor?.document.uri.fsPath : "fsPath" in source ? source.fsPath : source.path;
  const target = path === undefined ? null : scriptTargetOf(path);
  const link = target === null ? null : serverLinkOf(target, deps);
  if (target === null || link === null) {
    void vscode.window.showInformationMessage("Open on CPQ Server works for a library script of an environment in BML: Manage Customer Environments.");
  } else if (deps.service.isUnselected(target.codePath)) {
    void showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
  } else if ("reason" in link) {
    void vscode.window.showInformationMessage(link.reason);
  } else {
    await vscode.env.openExternal(vscode.Uri.parse(link.url, true));
  }
}
