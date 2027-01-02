// Whether a CPQ user may be changed at this moment: the mode, the administrator, production and the own login together.
// user-gate.ts and access.ts decide; this reads the settings for them and tells the user.

import * as vscode from "vscode";
import type { UsersPlace } from "./users-store.ts";
import { isGlobalAllowProd } from "../shared/publish-guard.ts";
import type { PermissionId } from "../shared/service-contract.ts";
import { ALLOW_PRODUCTION_USERS_SETTING, userChangeRefusal } from "../shared/user-gate.ts";
import type { OwnLogin, UserAction, UserChangeRefusal } from "../shared/user-gate.ts";
import { accessRefusal } from "./access-gate.ts";
import { noteRefused } from "./action-scope.ts";
import { stopForChange } from "./change-check.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";

const NEEDS: readonly PermissionId[] = ["manageCpqUsers"];
const OPEN_SETTINGS = "Open Settings";

/** Only from the user settings, so that a workspace cannot turn it on. */
const allowsProductionNow = (): boolean => isGlobalAllowProd(vscode.workspace.getConfiguration("argano.bml").inspect<boolean>(ALLOW_PRODUCTION_USERS_SETTING));

function gateRefusal(service: EnvironmentService, place: UsersPlace, action: UserAction, own: OwnLogin): UserChangeRefusal | null {
  const environment = service.findEnvironment(place.customer, place.environment)?.environment;
  return environment === undefined ? null : userChangeRefusal({ action, environment, allowsProduction: allowsProductionNow(), own });
}

/** Why an action is grey, or null. It says nothing to the user and asks nobody. */
export function whyNotChangeUser(service: EnvironmentService, place: UsersPlace, action: UserAction, own: OwnLogin): string | null {
  const url = service.findEnvironment(place.customer, place.environment)?.environment.url;
  return (gateRefusal(service, place, action, own) ?? accessRefusal({ needs: NEEDS, does: "write", url }))?.text ?? null;
}

/** True, with a message, when this change is not allowed now. Ask it before the question; `sendUserChange` asks it again. */
export function stopForUserChange(service: EnvironmentService, place: UsersPlace, action: UserAction, own: OwnLogin): boolean {
  if (stopForChange(service, place.customer, place.environment, () => NEEDS)) return true;
  const refusal = gateRefusal(service, place, action, own);
  if (refusal === null) return false;
  noteRefused(refusal.reason);
  const buttons = refusal.text.includes(ALLOW_PRODUCTION_USERS_SETTING) ? [OPEN_SETTINGS] : [];
  void showWarningMessage(refusal.text, ...buttons).then((choice) => {
    if (choice === OPEN_SETTINGS) void vscode.commands.executeCommand("workbench.action.openSettings", `argano.bml.${ALLOW_PRODUCTION_USERS_SETTING}`);
  });
  return true;
}
