import * as vscode from "vscode";
import type { CommandAction, CommandId } from "../shared/permissions.ts";
import { noteArguments, runAction } from "./action-scope.ts";

/** The only way to register a command of the extension (a test checks). */
export function registerCommand(id: CommandId, run: (...args: never[]) => unknown): vscode.Disposable {
  const action = id.slice("argano.bml.".length) as CommandAction;
  return vscode.commands.registerCommand(id, (...args: unknown[]) =>
    runAction(action, () => {
      noteArguments(args);
      return (run as (...args: unknown[]) => unknown)(...args);
    }),
  );
}
