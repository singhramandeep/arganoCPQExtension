// The check of a command before it changes something on a CPQ site. `cpqRequest` refuses it once more.

import * as vscode from "vscode";
import { environmentLabel } from "../shared/environment-tags.ts";
import { isReadOnly, type EnvironmentType } from "../shared/environments.ts";
import { notInSettingsMessage, notSentMessage } from "../shared/read-only.ts";
import type { PermissionId } from "../shared/service-contract.ts";
import { accessRefusal, tellRefusal } from "./access-gate.ts";
import { noteRefused } from "./action-scope.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";

/**
 * True, with a message, when the mode of the environment or the administrator does not allow it. Uses the settings and the
 * access of this moment: ask it first, and again just before sending, because both can change while a question is open.
 */
export function stopForChange(service: EnvironmentService, customer: string, environmentName: string, needs: (type: EnvironmentType) => readonly PermissionId[]): boolean {
  const environment = service.findEnvironment(customer, environmentName)?.environment;
  if (environment === undefined) {
    // Renamed or deleted while a question was open: nobody knows its mode any more.
    noteRefused("notFound");
    void showWarningMessage(notInSettingsMessage(customer, environmentName));
    return true;
  }
  if (isReadOnly(environment)) {
    noteRefused("environmentReadOnly");
    const button = "Manage Customer Environments";
    void showWarningMessage(notSentMessage(environmentLabel(customer, environment)), button).then((choice) => {
      if (choice === button) void vscode.commands.executeCommand("argano.bml.manageEnvironments", { customerName: customer, environmentName });
    });
    return true;
  }
  const refusal = accessRefusal({ needs: needs(environment.type), does: "write", url: environment.url });
  if (refusal === null) return false;
  noteRefused(refusal.reason);
  tellRefusal(refusal);
  return true;
}
