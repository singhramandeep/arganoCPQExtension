// Adds one CPQ user to one group, or takes it out, from the details of a user or a group. It reads the user first, asks, and
// sends one call. The answer is for the page: no name or login goes to a log line or a notification.

import * as vscode from "vscode";
import { isActive, personName } from "../shared/cpq-users.ts";
import type { CpqGroup, CpqUser, UsersAndGroups } from "../shared/cpq-users.ts";
import { SHARED_LOGIN, sharedLogins } from "../shared/cpq-user-writes.ts";
import { placeFor } from "../shared/environment-tags.ts";
import { byText, companyLabels } from "../shared/user-directory.ts";
import { editOf, editProblems, groupNote, isEmptyEdit, isMember } from "../shared/user-edit.ts";
import type { LastFetch, UserForChange, UserValues } from "../shared/user-edit.ts";
import { refOf } from "../shared/user-form.ts";
import { editQuestion } from "../shared/user-question.ts";
import { readUserForChange, sendUserChange } from "./change-user.ts";
import type { ChangeUserDeps } from "./change-user.ts";
import { showQuickPick, showWarningMessage } from "./dialogs.ts";
import { withElapsed } from "./progress.ts";
import { stopForUserChange } from "./user-change-gate.ts";
import type { UsersPlace } from "./users-store.ts";
import { noticeOf, nothingSent } from "./webviews/user-notice-html.ts";
import type { UserNotice } from "./webviews/user-notice-html.ts";

export interface Membership {
  user: CpqUser;
  group: CpqGroup;
  isAdded: boolean;
}

const described = (name: string, company: string): string => (company === "" ? name : `${name} · ${company}`);

/** The groups that the user is not in. One that cannot be chosen is there and says why. */
export async function pickGroup(user: CpqUser, data: UsersAndGroups): Promise<CpqGroup | undefined> {
  const { groups } = data;
  const companyOf = companyLabels({ data });
  const items = groups
    .filter((group) => !isMember(user.groups ?? [], refOf(group)))
    .map((group) => ({ label: group.name || group.variableName, description: described(group.variableName, companyOf(group.company)), detail: groupNote(refOf(group), groups)?.text, group }))
    .sort((a, b) => byText(a.label, b.label));
  return (await showQuickPick(items, { placeHolder: "Choose a group to add the user to", matchOnDescription: true }))?.group;
}

/** The users that are not in the group, or of whom that is not known. */
export async function pickUser(group: CpqGroup, data: UsersAndGroups): Promise<CpqUser | undefined> {
  const companyOf = companyLabels({ data });
  const shared = sharedLogins(data.users);
  const noteOf = (user: CpqUser): string | undefined => (shared.has(user.login.toLowerCase()) ? SHARED_LOGIN : isActive(user) === false ? "This user is inactive." : undefined);
  const items = data.users
    .filter((user) => !isMember(user.groups ?? [], refOf(group)))
    .map((user) => ({ label: personName(user), description: described(user.login, companyOf(user.company)), detail: noteOf(user), user }))
    .sort((a, b) => byText(a.label, b.label));
  return (await showQuickPick(items, { placeHolder: "Choose a user to add to the group", matchOnDescription: true }))?.user;
}

function wantedOf({ values }: UserForChange, { group, isAdded }: Membership): UserValues {
  const ref = refOf(group);
  const groups = values.groups ?? [];
  if (isAdded) return { ...values, groups: isMember(groups, ref) ? values.groups : [...groups, ref] };
  return { ...values, groups: values.groups?.filter((other) => !isMember([ref], other)) ?? null };
}

/** Why there is nothing to ask; null when the change can be made. */
function whyNothing(before: UserForChange, wanted: UserValues, { isAdded }: Membership, fetched: LastFetch): string | null {
  if (before.values.groups === null) return "CPQ did not send the groups of this user, so they cannot be changed. Get the users and groups again first.";
  if (isEmptyEdit(editOf(before.values, wanted))) return isAdded ? "On CPQ the user is in this group already." : "On CPQ the user is not in this group any more.";
  return editProblems(before, wanted, fetched).join(" ") || null;
}

/** What to show on the page; null when the user said no or has a message already. */
export async function changeMembership(deps: ChangeUserDeps, place: UsersPlace, membership: Membership): Promise<UserNotice | null> {
  const { service, users } = deps;
  if (stopForUserChange(service, place, "edit", "no")) return null;
  const inProgress = <T>(title: string, run: () => Promise<T>): Thenable<T> => withElapsed({ location: vscode.ProgressLocation.Notification, title }, run);
  const before = await inProgress("Reading the user from CPQ...", () => readUserForChange(deps, place, membership.user));
  const selected = service.findEnvironment(place.customer, place.environment);
  if (before === null || selected === null) return null;
  if (typeof before === "string") return { kind: "error", title: "Nothing was sent.", text: before };
  const wanted = wantedOf(before, membership);
  const data = users.dataOf(place);
  const why = whyNothing(before, wanted, membership, data ?? { users: [], groups: [] });
  if (why !== null) return nothingSent(why);
  const { message, detail, button } = editQuestion(placeFor(selected.customer, selected.environment), before, wanted, data?.users ?? []);
  if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return null;
  return noticeOf(await inProgress("Changing the user on CPQ...", () => sendUserChange(deps, place, { kind: "edit", before, wanted })));
}
