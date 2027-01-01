import * as vscode from "vscode";
import type { CommandAction, CommandId } from "../shared/permissions.ts";
import { runAction } from "./action-scope.ts";

/** The only way to register a command of the extension (a test checks). A command that is not allowed says why and does nothing. */
export function registerCommand(id: CommandId, run: (...args: never[]) => unknown): vscode.Disposable {
  const action = id.slice("argano.bml.".length) as CommandAction;
  return vscode.commands.registerCommand(id, (...args: unknown[]) => runAction(action, () => (run as (...args: unknown[]) => unknown)(...args), { args }));
}
