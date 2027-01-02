// "Delete Users and Groups Data": the CPQ users, groups, access segments and changes of one environment on this computer.
// It is personal data, so it does not go to the Recycle Bin. Nothing changes on CPQ.

import * as vscode from "vscode";
import { environmentKey } from "../../shared/environments.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import type { StepLock } from "../step-lock.ts";
import type { UsersStore } from "../users-store.ts";

const DELETE = "Delete";
const DETAIL =
  "This deletes the users, the groups with their access, and the changes from this computer. They do not go to the Recycle Bin, and the earlier changes cannot be fetched again.\n\n" +
  "Nothing changes on the CPQ server.";

export interface DeleteUsersDeps {
  service: Pick<EnvironmentService, "labelOf">;
  users: Pick<UsersStore, "hasData" | "remove">;
  lock: Pick<StepLock, "run">;
  output: vscode.OutputChannel;
}

export async function deleteUsersAndGroups({ service, users, lock, output }: DeleteUsersDeps, row?: { customerName?: string; environmentName?: string }): Promise<boolean> {
  const { customerName: customer, environmentName: environment } = row ?? {};
  if (customer === undefined || environment === undefined) {
    void vscode.window.showInformationMessage("Right-click Users or User Groups in the CPQ Explorer to delete this data.");
    return false;
  }
  const label = service.labelOf(customer, environment);
  // A fetch that runs would write the data again.
  return lock.run({ action: null, title: `Delete Users and Groups Data of ${label}`, place: environmentKey(customer, environment) }, async () => {
    if (!users.hasData({ customer, environment })) {
      void vscode.window.showInformationMessage(`${label} has no users and groups on this computer.`);
      return false;
    }
    if ((await showWarningMessage(`Delete the users and groups data of ${label}?`, { modal: true, detail: DETAIL }, DELETE)) !== DELETE) return false;
    try {
      await users.remove({ customer, environment });
    } catch (error) {
      log(output, `The users and groups of ${label} could not be deleted`, error);
      void showErrorMessage(`The users and groups of ${label} could not be deleted. Close programs that use their files, then try again.`);
      return false;
    }
    log(output, `Deleted the users and groups of ${label} from this computer`);
    void vscode.window.showInformationMessage(`Deleted the users and groups of ${label} from this computer.`);
    return true;
  });
}
