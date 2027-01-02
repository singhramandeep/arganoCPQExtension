// What every page or question about one CPQ user starts with: the user of the row in the last fetch, and that user as CPQ has it
// now. No message here names the user.

import * as vscode from "vscode";
import { userKey } from "../shared/cpq-users.ts";
import type { CpqUser } from "../shared/cpq-users.ts";
import type { UserForChange } from "../shared/user-edit.ts";
import { readUserForChange } from "./change-user.ts";
import type { ChangeUserDeps } from "./change-user.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { ownerKey } from "./cpq-tasks.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import { withElapsed } from "./progress.ts";
import type { UsersPlace } from "./users-store.ts";

/** The argument of a command about one user, as a user row of the CPQ Explorer has it. */
export interface UserRowArgument {
  customerName?: string;
  environmentName?: string;
  userKey?: string;
}

export interface FetchedUser {
  place: UsersPlace;
  user: CpqUser;
}

/** Null, with a message, when the user is not in the last fetch. */
export function userOfRow({ users }: Pick<ChangeUserDeps, "users">, row: UserRowArgument): FetchedUser | null {
  const place = { customer: row.customerName ?? "", environment: row.environmentName ?? "" };
  const user = users.dataOf(place)?.users.find((one) => userKey(one) === row.userKey);
  if (user !== undefined) return { place, user };
  void showWarningMessage("This user is not in the last fetch. Get the users and groups again first.");
  return null;
}

/** Reads the user from CPQ. Null, mostly with a message, when that did not work or the settings are about another site by now. */
export async function readForPage(deps: ChangeUserDeps, { place, user }: FetchedUser): Promise<{ selected: SelectedEnvironment; user: UserForChange } | null> {
  const find = (): SelectedEnvironment | null => deps.service.findEnvironment(place.customer, place.environment);
  const before = find();
  const read = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Reading the user from CPQ..." }, () => readUserForChange(deps, place, user));
  if (typeof read === "string") void showErrorMessage(read);
  const now = find();
  if (read === null || typeof read === "string" || before === null || now === null || ownerKey(now) !== ownerKey(before)) return null;
  return { selected: now, user: read };
}
