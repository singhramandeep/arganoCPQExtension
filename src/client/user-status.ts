// Inactivates or activates one CPQ user: reads the user, asks, and sends the status once. The answer is for the page Users and
// Groups, because it can name the user: no name or login goes to a log line or a notification.

import * as vscode from "vscode";
import { personName, userKey } from "../shared/cpq-users.ts";
import { placeFor } from "../shared/environment-tags.ts";
import { statusDrift } from "../shared/user-edit.ts";
import type { UserForChange } from "../shared/user-edit.ts";
import { scriptsNaming, statusQuestion } from "../shared/user-question.ts";
import { noteRefused } from "./action-scope.ts";
import { sendUserChange } from "./change-user.ts";
import type { ChangeUserDeps } from "./change-user.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { showWarningMessage } from "./dialogs.ts";
import { withElapsed } from "./progress.ts";
import { stopForUserChange } from "./user-change-gate.ts";
import { readForPage, userOfRow } from "./user-page-opener.ts";
import type { UserRowArgument } from "./user-page-opener.ts";
import type { UserReferenceSearches } from "./user-reference-searches.ts";
import type { UsersPlace } from "./users-store.ts";
import { statusDriftNotice, statusNoticeOf } from "./webviews/user-notice-html.ts";
import type { UserNotice } from "./webviews/user-notice-html.ts";

export interface UserStatusDeps extends ChangeUserDeps {
  references: Pick<UserReferenceSearches, "stateOf" | "start">;
}

async function isConfirmed({ references }: UserStatusDeps, place: UsersPlace, { customer, environment }: SelectedEnvironment, user: UserForChange, isActivated: boolean): Promise<boolean> {
  const state = references.stateOf(place);
  const scripts = scriptsNaming(state?.status === "found" ? state.found : null, userKey(user.user));
  const { message, detail, button } = statusQuestion(placeFor(customer, environment), user, isActivated, scripts);
  return (await showWarningMessage(message, { modal: true, detail }, button)) === button;
}

/** What to show on the page; null when the user said no or has a message already. */
export async function changeUserStatus(deps: UserStatusDeps, row: UserRowArgument, isActivated: boolean): Promise<UserNotice | null> {
  const { service, references } = deps;
  const action = isActivated ? "activate" : "inactivate";
  const found = userOfRow(deps, row);
  if (found === null || stopForUserChange(service, found.place, action, "no")) return null;
  const { place } = found;
  // From the CPQ Explorer there can be no search yet. The question does not wait for it, and says what is not known.
  if (references.stateOf(place) === null) void references.start(place);
  const read = await readForPage(deps, found);
  if (read === null || stopForUserChange(service, place, action, read.user.own)) return null;
  const drift = statusDrift(read.user.user, isActivated);
  if (drift !== null) {
    noteRefused("conflict");
    return statusDriftNotice(drift);
  }
  if (!(await isConfirmed(deps, place, read.selected, read.user, isActivated))) return null;
  const title = `${isActivated ? "Activating" : "Inactivating"} the user on CPQ...`;
  const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title }, () => sendUserChange(deps, place, { kind: "status", user: read.user.user, isActivated }));
  return statusNoticeOf(result, personName(read.user.user), isActivated);
}
