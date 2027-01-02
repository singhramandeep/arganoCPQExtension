// The question before a CPQ user is changed: who, where, and what changes from which value to which. It is only for a dialog
// that closes with its answer: never log it or put it in a notification. Pure.

import { counted } from "./counted.ts";
import { HOST_COMPANY, isActive, personName } from "./cpq-users.ts";
import type { CpqGroup, CpqUser } from "./cpq-users.ts";
import { placeLabel } from "./environment-tags.ts";
import type { EnvironmentPlace } from "./environments.ts";
import { lastLoginWords } from "./user-details.ts";
import { editOf, editWarnings, newUserRows, newUserWarnings, questionRows, takesUserAdmin } from "./user-edit.ts";
import type { NewUser, UserForChange, UserValues } from "./user-edit.ts";
import { ownLoginWarning } from "./user-gate.ts";
import type { UserAction } from "./user-gate.ts";
import type { ScriptReference } from "./user-references.ts";

export interface UserQuestion {
  message: string;
  detail: string;
  button: string;
}

export interface UserQuestionInput {
  place: EnvironmentPlace;
  user: Pick<CpqUser, "company" | "login" | "firstName" | "lastName">;
  /** At the start of a sentence, such as "Change". */
  verb: string;
  button: string;
  /** What changes, one thing in each line. */
  changes: readonly string[];
  warnings: readonly string[];
}

/** A value of CPQ cannot add a line of its own. */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** For every change of a user, also for one that is not an edit. */
export function userQuestion({ place, user, verb, button, changes, warnings }: UserQuestionInput): UserQuestion {
  const start = place.type === "non-prod" ? verb : `PRODUCTION: ${verb.charAt(0).toLowerCase()}${verb.slice(1)}`;
  const company = user.company === HOST_COMPANY ? [] : [`Company: ${user.company}`];
  return {
    message: `${start} the CPQ user ${oneLine(personName(user))} (${oneLine(user.login)}) on ${placeLabel(place)}?`,
    detail: [[...company, ...changes], warnings].map((lines) => lines.map(oneLine).join("\n")).filter((text) => text !== "").join("\n\n"),
    button,
  };
}

export const actionOfEdit = (before: UserValues, wanted: UserValues): UserAction => (takesUserAdmin(editOf(before, wanted), wanted) ? "removeUserAdmin" : "edit");

/** `users` are those of the last fetch. */
export function editQuestion(place: EnvironmentPlace, before: UserForChange, wanted: UserValues, users: readonly CpqUser[]): UserQuestion {
  const rows = questionRows(before.values, wanted);
  const own = ownLoginWarning(actionOfEdit(before.values, wanted), before.own);
  return userQuestion({
    place, user: before.user, verb: "Change", button: "Save to CPQ",
    changes: rows.map(({ title, before: from, after }) => `${title}: ${from} → ${after}`),
    warnings: [...editWarnings(before, wanted, users), ...(own === null ? [] : [own])],
  });
}

/** What a search for users in BML found, and whether it looked at any script. */
export interface SearchedUsers {
  users: ReadonlyMap<string, readonly ScriptReference[]>;
  downloaded: number;
  serverScripts: "counted" | "noAllCode" | "off";
}

/** In how many scripts BML names the user; null when that is not known, because no script was searched. */
export function scriptsNaming(found: SearchedUsers | null, key: string): number | null {
  if (found === null || (found.downloaded === 0 && found.serverScripts !== "counted")) return null;
  return new Set((found.users.get(key) ?? []).map(({ path }) => path)).size;
}

function namingLine(scripts: number | null): string {
  if (scripts === null) return "It is not known whether BML names this user, because there is no result of a search in the scripts.";
  return scripts === 0 ? "No reference to this user was found in the scripts that were searched." : `BML names this user in ${counted(scripts, "script")}.`;
}

/** `scripts` comes from `scriptsNaming`. */
export function statusQuestion(place: EnvironmentPlace, { user, own }: UserForChange, isActivated: boolean, scripts: number | null): UserQuestion {
  const verb = isActivated ? "Activate" : "Inactivate";
  const warning = ownLoginWarning(isActivated ? "activate" : "inactivate", own);
  return userQuestion({
    place, user, verb, button: `${verb} User`,
    changes: [isActivated ? "Status: Inactive → Active" : "Status: Active → Inactive", `Last login: ${lastLoginWords(user)}`],
    warnings: [
      `This person can ${isActivated ? "log in to CPQ again" : "no longer log in to CPQ"}. The groups, access permissions and rights stay as they are.`,
      namingLine(scripts),
      ...(warning === null ? [] : [warning]),
    ],
  });
}

export const INACTIVE_PASSWORD = "This user is inactive. A new password does not change that: activate the user as well.";

/** `warnings` are those about the password itself. */
export function passwordQuestion(place: EnvironmentPlace, { user, own }: UserForChange, { isEmailed, warnings }: { isEmailed: boolean; warnings: readonly string[] }): UserQuestion {
  const warning = ownLoginWarning("resetPassword", own);
  return userQuestion({
    place, user, verb: "Reset the password of", button: "Reset Password",
    changes: ["Password: the one of now → the new one on the page", passwordLine(isEmailed)],
    warnings: [
      ...(isActive(user) === false ? [INACTIVE_PASSWORD] : []),
      ...(isEmailed && user.email?.trim() === "" ? ["This user has no email on CPQ, so the password cannot arrive there."] : []),
      ...warnings,
      ...(warning === null ? [] : [warning]),
    ],
  });
}

/** Whether CPQ tells the user the password, for the question. The password itself is never in a question. */
export const passwordLine = (isEmailed: boolean): string => (isEmailed ? "CPQ emails the password to the user." : "CPQ does not email the password: pass it on yourself.");

export interface CreateQuestionInput {
  user: NewUser;
  /** The user that the new one is like. */
  source: UserForChange;
  isEmailed: boolean;
  passwordWarnings: readonly string[];
}

/** `fetched` has the groups and users of the last fetch. */
export function createQuestion(place: EnvironmentPlace, { user, source, isEmailed, passwordWarnings }: CreateQuestionInput, fetched: { groups: readonly CpqGroup[]; users: readonly CpqUser[] }): UserQuestion {
  return userQuestion({
    place, user, verb: "Create", button: "Create User",
    changes: [`Like: ${personName(source.user)}`, ...newUserRows(user).map(({ title, value }) => `${title}: ${value}`), passwordLine(isEmailed)],
    warnings: [...newUserWarnings(user, source, fetched.groups, fetched.users), ...passwordWarnings],
  });
}
