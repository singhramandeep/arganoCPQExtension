// Tells the views when a `.bmlrules.json` changed, so that "not checked" and the button in the Metadata panel stay right.

import * as vscode from "vscode";
import { RULES_FILE } from "../shared/suppressions.ts";

const changes = new vscode.EventEmitter<void>();

export const onDidChangeRulesFiles = changes.event;

export function registerRulesFileWatcher(context: vscode.ExtensionContext): void {
  const watcher = vscode.workspace.createFileSystemWatcher(`**/${RULES_FILE}`);
  const tell = (): void => changes.fire();
  context.subscriptions.push(changes, watcher, watcher.onDidCreate(tell), watcher.onDidChange(tell), watcher.onDidDelete(tell));
}
