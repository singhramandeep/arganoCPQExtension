// The check of a command before it changes something on a CPQ site. `cpqRequest` refuses it once more.

import * as vscode from "vscode";
import { environmentLabel } from "../shared/environment-tags.ts";
import { isReadOnly } from "../shared/environments.ts";
import { notSentMessage } from "../shared/read-only.ts";
import { noteRefused } from "./action-scope.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";

/**
 * True, with a message, when the environment is read-only. Reads the settings of this moment: ask it first, and again just
 * before sending, because the mode can change while a question is open.
 */
export function stopForReadOnly(service: EnvironmentService, customer: string, environmentName: string): boolean {
  const environment = service.findEnvironment(customer, environmentName)?.environment;
  if (environment === undefined || !isReadOnly(environment)) return false;
  noteRefused("environmentReadOnly");
  const button = "Manage Customer Environments";
  void showWarningMessage(notSentMessage(environmentLabel(customer, environment)), button).then((choice) => {
    if (choice === button) void vscode.commands.executeCommand("argano.bml.manageEnvironments", { customerName: customer, environmentName });
  });
  return true;
}
