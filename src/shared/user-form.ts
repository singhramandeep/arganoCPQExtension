// The form for a CPQ user: which values it offers, and what the page sent becomes of them. The page can send anything, so only
// known fields and offered values count. It is about people: never log it. Pure.

import { groupKey } from "./cpq-users.ts";
import type { AccessPermission, CodedValue, CpqGroup, CpqUser, GroupRef } from "./cpq-users.ts";
import { byText, codedWords } from "./user-directory.ts";
import { ADMIN_RIGHTS, CODED_FIELDS, groupNote, hasKnownPermissions, isMember, TEXT_FIELDS, withPermission } from "./user-edit.ts";
import type { CodedField, UserValues } from "./user-edit.ts";

export const CHOICES_NOTE = "These are the values that users of this site already have. CPQ may offer more. Choose one of these for now, and change it later in CPQ if you need another one.";

export type UserChoices = Readonly<Record<CodedField, readonly CodedValue[]>>;

/** What a value is known by on the page. */
export const choiceKey = ({ value, label }: CodedValue): string => JSON.stringify(value ?? [label]);

/**
 * Alone decides which values the form offers. They come from the users of the last fetch, because no call that lists them
 * was found. Languages and currencies of the company can be added here when a real site shows that CPQ sends them.
 */
export function siteChoices(users: readonly CpqUser[], own: UserValues): UserChoices {
  const valuesOf = (field: CodedField): CodedValue[] => {
    const all = [own[field], ...users.map((user) => user[field]).filter((value) => value?.value !== null)].filter((value) => value !== null);
    return [...new Map(all.reverse().map((value) => [choiceKey(value), value])).values()].sort((a, b) => byText(codedWords(a), codedWords(b)));
  };
  return Object.fromEntries(CODED_FIELDS.map((field) => [field, valuesOf(field)])) as Record<CodedField, CodedValue[]>;
}

export const permissionKey = ({ type, variableName }: Pick<AccessPermission, "type" | "variableName">): string => JSON.stringify([type, variableName]);

/** Each access permission that this user or another one has. Empty when those of this user are not known: then they cannot be changed. */
export function permissionChoices(users: readonly CpqUser[], own: UserValues): AccessPermission[] {
  if (!hasKnownPermissions(own.accessPermissions)) return [];
  const all = [...users.flatMap(({ accessPermissions }) => accessPermissions ?? []), ...(own.accessPermissions ?? [])].filter(({ type }) => type !== null);
  const wordsOf = ({ type, name, variableName }: AccessPermission): string => `${type} ${name || variableName}`;
  return [...new Map(all.map((permission) => [permissionKey(permission), permission])).values()].sort((a, b) => byText(wordsOf(a), wordsOf(b)));
}

/** What the page sent: each field and permission by its key. */
export interface TypedForm {
  fields?: unknown;
  permissions?: unknown;
}

const recordOf = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
/** A right that is not known has a list instead of a tick. */
const RIGHT_WORDS: Readonly<Record<string, boolean | null>> = { yes: true, no: false, "": null };
const rightOf = (value: unknown, otherwise: boolean | null): boolean | null =>
  typeof value === "boolean" ? value : typeof value === "string" && Object.hasOwn(RIGHT_WORDS, value) ? RIGHT_WORDS[value] : otherwise;

/** What the page offers, and the values that CPQ has: only what is not known there can be not known again. */
export interface OfferedForm {
  choices: UserChoices;
  permissions: readonly AccessPermission[];
  known: UserValues;
}

/** The values with what was typed. What the page did not send stays as it is. */
export function readForm(values: UserValues, { fields, permissions }: TypedForm, offered: OfferedForm): UserValues {
  const [sent, ticks] = [recordOf(fields), recordOf(permissions)];
  const next = { ...values };
  for (const field of TEXT_FIELDS) {
    const text = sent[field];
    if (typeof text === "string") next[field] = text;
  }
  for (const field of CODED_FIELDS) {
    const isNotKnown = sent[field] === "" && offered.known[field] === null;
    next[field] = isNotKnown ? null : (offered.choices[field].find((choice) => choiceKey(choice) === sent[field]) ?? next[field]);
  }
  for (const right of ["sso", ...ADMIN_RIGHTS] as const) next[right] = rightOf(sent[right], next[right]);
  for (const permission of offered.permissions) {
    const isGiven = ticks[permissionKey(permission)];
    if (typeof isGiven === "boolean" && next.accessPermissions !== null) next.accessPermissions = withPermission(next.accessPermissions, permission, isGiven);
  }
  return next;
}

export interface GroupMatch {
  key: string;
  ref: GroupRef;
  /** Why it cannot be chosen, or what to know before. */
  note: ReturnType<typeof groupNote>;
}

export const refOf = ({ company, variableName, name }: CpqGroup): GroupRef => ({ company, variableName, name });

/** The groups that the user is not in, by name. `text` is searched in both names; without it nothing is found. */
export function groupMatches(groups: readonly CpqGroup[], own: readonly GroupRef[], text: string): GroupMatch[] {
  const searched = text.trim().toLowerCase();
  if (searched === "") return [];
  return groups
    .filter((group) => `${group.name ?? ""}\n${group.variableName}`.toLowerCase().includes(searched) && !isMember(own, refOf(group)))
    .sort((a, b) => byText(a.name || a.variableName, b.name || b.variableName))
    .map((group) => ({ key: groupKey(group), ref: refOf(group), note: groupNote(refOf(group), groups) }));
}
