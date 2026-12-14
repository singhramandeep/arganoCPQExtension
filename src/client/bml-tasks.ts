// Terminal > Run Task entries for Validate and Pre-Publish Check, so they can be bound in tasks.json.

import * as vscode from "vscode";
import { BML_TASKS, commandForTask } from "./bml-task-actions.ts";
import { log } from "./files.ts";

const TASK_TYPE = "bml";

/** A pseudo-terminal that runs one extension command and closes; its result shows in the usual messages and output log. */
function commandTerminal(command: string, output: vscode.OutputChannel): vscode.Pseudoterminal {
  const write = new vscode.EventEmitter<string>();
  const close = new vscode.EventEmitter<number>();
  return {
    onDidWrite: write.event,
    onDidClose: close.event,
    open: () => {
      write.fire(`Running ${command}...\r\n`);
      vscode.commands.executeCommand(command).then(
        () => close.fire(0),
        (error: unknown) => {
          log(output, `Task ${command} failed`, error);
          write.fire(`Failed: ${error instanceof Error ? error.message : String(error)}\r\n`);
          close.fire(1);
        },
      );
    },
    close: () => undefined,
  };
}

function taskFor(definition: vscode.TaskDefinition, label: string, output: vscode.OutputChannel): vscode.Task | undefined {
  const command = commandForTask(String(definition.action));
  if (command === undefined) return undefined;
  return new vscode.Task(definition, vscode.TaskScope.Workspace, label, "BML", new vscode.CustomExecution(async () => commandTerminal(command, output)));
}

export function registerBmlTasks(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  context.subscriptions.push(
    vscode.tasks.registerTaskProvider(TASK_TYPE, {
      provideTasks: () => BML_TASKS.flatMap((t) => taskFor({ type: TASK_TYPE, action: t.action }, t.label, output) ?? []),
      resolveTask: (task) => taskFor(task.definition, task.name, output),
    }),
  );
}
