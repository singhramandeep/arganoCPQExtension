// The question before a CPQ user is changed: who, where, and what changes from which value to which. It is only for a dialog
// that closes with its answer: never log it or put it in a notification. Pure.

import { HOST_COMPANY, personName } from "./cpq-users.ts";
import type { CpqGroup, CpqUser } from "./cpq-users.ts";
import { placeLabel } from "./environment-tags.ts";
import type { EnvironmentPlace } from "./environments.ts";
import { editOf, editWarnings, newUserRows, newUserWarnings, questionRows, takesUserAdmin } from "./user-edit.ts";
import type { NewUser, UserForChange, UserValues } from "./user-edit.ts";
import { ownLoginWarning } from "./user-gate.ts";
import type { UserAction } from "./user-gate.ts";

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
