// Editing a CPQ user and creating one like it: the fields, what is different, what may not be sent, and the warnings.
// Nothing here calls CPQ or knows how it is asked; that is in cpq-user-writes.ts. All of this is personal data.

import { addressesOf, groupKey, hasSso, isActive, linkGroups, userKey } from "./cpq-users.ts";
import type { AccessPermission, CodedValue, CpqGroup, CpqUser, GroupRef, UserDetails, UserId, UsersAndGroups } from "./cpq-users.ts";
import { oauthClientIdOf, phoneOf } from "./cpq-user-writes.ts";
import type { Environment } from "./environments.ts";
import { userPropertyTitle } from "./user-changes.ts";
import { ownLoginOf } from "./user-gate.ts";
import type { OwnLogin } from "./user-gate.ts";

const TEXT_FIELDS = ["firstName", "lastName", "email", "jobTitle", "phone", "externalSsoId"] as const;
/** The values that a site has a list of. They can be changed, but not emptied. */
export const CODED_FIELDS = ["type", "language", "currency", "timeZone", "numberFormat", "dateFormat", "units"] as const;
/** Shown in their own section, with a warning. */
export const ADMIN_RIGHTS = ["isUserAdmin", "isAccessAdmin", "isApplicationAdmin", "isProxy"] as const;
/** In the order of the page. */
const FIELDS = ["firstName", "lastName", "email", "jobTitle", "phone", ...CODED_FIELDS, "sso", "externalSsoId", ...ADMIN_RIGHTS] as const;

type TextField = (typeof TEXT_FIELDS)[number];
type CodedField = (typeof CODED_FIELDS)[number];
export type AdminRight = (typeof ADMIN_RIGHTS)[number];
export type UserField = (typeof FIELDS)[number];

/** Everything about a user that can be edited. `null` is "not known", as in cpq-users.ts. */
export type UserValues = Record<TextField, string | null> & Record<CodedField, CodedValue | null> & Record<AdminRight | "sso", boolean | null> & Pick<CpqUser, "groups" | "accessPermissions">;
export type NewUser = UserId & UserValues;

/** One user as CPQ has it at this moment. */
export interface UserForChange {
  /** What is stored. It has no phone. */
  user: CpqUser;
  values: UserValues;
  /** Whether the extension signs in as this user. */
  own: OwnLogin;
}

export const fieldTitle = (field: UserField): string => (field === "phone" ? "Phone" : userPropertyTitle(field));

/** `groups` are those of the site; they say of which company each group of the user is. */
export function userForChange(env: Pick<Environment, "platform" | "username" | "oauthClientId">, read: CpqUser, details: UserDetails, groups: readonly CpqGroup[]): UserForChange {
  const [user] = linkGroups([read], groups);
  const { firstName, lastName, email, jobTitle, externalSsoId, type, language, currency, timeZone, numberFormat, dateFormat, units } = user;
  const { isUserAdmin, isAccessAdmin, isApplicationAdmin, isProxy, accessPermissions } = user;
  return {
    user,
    values: {
      firstName, lastName, email, jobTitle, externalSsoId, phone: phoneOf(details), type, language, currency, timeZone, numberFormat, dateFormat, units,
      sso: hasSso(user), isUserAdmin, isAccessAdmin, isApplicationAdmin, isProxy, groups: user.groups, accessPermissions,
    },
    own: ownLoginOf(env, user, oauthClientIdOf(details)),
  };
}

// ---- what is different ----

/** What the user changed. Only this is sent, and only this is compared with CPQ. */
export interface UserEdit {
  fields: UserField[];
  joins: GroupRef[];
  leaves: GroupRef[];
  hasPermissions: boolean;
}

const NOT_KNOWN = "(not known)";
const isCoded = (value: unknown): value is CodedValue => typeof value === "object" && value !== null;
/** A text that CPQ did not send is the same as an empty one: Oracle does not say that it leaves out empty fields. */
const keyOf = (value: UserValues[UserField]): string => (isCoded(value) ? `${value.value === null ? "words" : "code"}:${String(value.value ?? value.label)}` : String(value ?? ""));
const wordsOf = (value: UserValues[UserField]): string =>
  value === null ? NOT_KNOWN : typeof value === "boolean" ? (value ? "Yes" : "No") : isCoded(value) ? value.label || String(value.value) : value === "" ? "(empty)" : value;

/** The company of a group is not always known; then the name is enough. */
const isSameGroup = (a: GroupRef, b: GroupRef): boolean => a.variableName === b.variableName && (a.company === null || b.company === null || a.company === b.company);
const without = (groups: readonly GroupRef[], others: readonly GroupRef[]): GroupRef[] => groups.filter((group) => !others.some((other) => isSameGroup(group, other)));
const groupName = ({ name, variableName }: GroupRef): string => name || variableName;

/** The permissions that are given, or null when that is not certain. One without access is the same as none. */
function givenOf(permissions: readonly AccessPermission[] | null): AccessPermission[] | null {
  const isCertain = permissions?.every(({ type, hasAccess }) => type !== null && hasAccess !== null) === true;
  return isCertain ? permissions.filter(({ hasAccess }) => hasAccess) : null;
}
const permissionsKey = (permissions: readonly AccessPermission[] | null): string =>
  JSON.stringify(givenOf(permissions)?.map(({ type, variableName }) => `${type}/${variableName}`).sort() ?? permissions);

export function editOf(before: UserValues, wanted: UserValues): UserEdit {
  const [old, groups] = [before.groups ?? [], wanted.groups ?? []];
  return {
    fields: FIELDS.filter((field) => keyOf(before[field]) !== keyOf(wanted[field])),
    joins: without(groups, old),
    leaves: wanted.groups === null ? [] : without(old, groups),
    hasPermissions: permissionsKey(before.accessPermissions) !== permissionsKey(wanted.accessPermissions),
  };
}

export const isEmptyEdit = ({ fields, joins, leaves, hasPermissions }: UserEdit): boolean => fields.length + joins.length + leaves.length === 0 && !hasPermissions;

/** One thing that the edit changes, as it can be read from any version of the user. */
interface Cell {
  title: string;
  key: (values: UserValues) => string;
  words: (values: UserValues) => string;
}

function memberCell(group: GroupRef): Cell {
  const words = ({ groups }: UserValues): string => (groups === null ? NOT_KNOWN : groups.some((other) => isSameGroup(group, other)) ? "Member" : "Not a member");
  return { title: `Group ${groupName(group)}`, key: words, words };
}

const PERMISSIONS: Cell = {
  title: "Access permissions",
  key: ({ accessPermissions }) => permissionsKey(accessPermissions),
  words: ({ accessPermissions }) => givenOf(accessPermissions)?.map(({ name, variableName }) => name || variableName).join(", ").replace(/^$/, "None") ?? NOT_KNOWN,
};

const cellsOf = ({ fields, joins, leaves, hasPermissions }: UserEdit): Cell[] => [
  ...fields.map((field): Cell => ({ title: fieldTitle(field), key: (values) => keyOf(values[field]), words: (values) => wordsOf(values[field]) })),
  ...[...joins, ...leaves].map(memberCell),
  ...(hasPermissions ? [PERMISSIONS] : []),
];

/** For the question: what changes from which value to which. */
export const editRows = (edit: UserEdit, before: UserValues, wanted: UserValues): { title: string; before: string; after: string }[] =>
  cellsOf(edit).map(({ title, words }) => ({ title, before: words(before), after: words(wanted) }));

/** The administrator rights that are turned on, in words: the question names each one. */
export const rightsTurnedOn = ({ fields }: UserEdit, wanted: UserValues): string[] => ADMIN_RIGHTS.filter((right) => fields.includes(right) && wanted[right] === true).map(fieldTitle);
export const takesUserAdmin = ({ fields }: UserEdit, wanted: UserValues): boolean => fields.includes("isUserAdmin") && wanted.isUserAdmin !== true;

/** Something that the user wants to change has another value on CPQ than when the page was opened. */
export interface Drift {
  title: string;
  before: string;
  now: string;
  wanted: string;
}

export const driftOf = (edit: UserEdit, { before, wanted, now }: Record<"before" | "wanted" | "now", UserValues>): Drift[] =>
  cellsOf(edit).filter(({ key }) => key(before) !== key(now)).map(({ title, words }) => ({ title, before: words(before), now: words(now), wanted: words(wanted) }));

const ACTIVITY = { true: "Active", false: "Inactive", null: NOT_KNOWN } as const;
/** Null when the user still has the other status. */
export function statusDrift(now: Pick<CpqUser, "status">, isActivated: boolean): Drift | null {
  const active = isActive(now);
  return active === !isActivated ? null : { title: "Status", before: ACTIVITY[`${!isActivated}`], now: ACTIVITY[`${active}`], wanted: ACTIVITY[`${isActivated}`] };
}

/** What CPQ does not have as it was sent, although it accepted it. A value that it does not send is not known, so it is not named. */
export const notTaken = (edit: UserEdit, wanted: UserValues, now: UserValues): string[] =>
  cellsOf(edit).filter(({ key, words }) => key(wanted) !== key(now) && words(now) !== NOT_KNOWN).map(({ title }) => title);

/** For `notTaken` of a new user: the groups, the permissions and every administrator right, also those that must be off. */
export const editOfNewUser = (user: NewUser): UserEdit => ({
  fields: [...ADMIN_RIGHTS], joins: user.groups ?? [], leaves: [], hasPermissions: user.accessPermissions !== null,
});

// ---- what may not be sent ----

const isOneEmail = (email: string | null): boolean => /^[^\s@]+@[^\s@]+$/.test(email ?? "");
const ONE_EMAIL = "An email needs one @ and no spaces.";
const isMissing = (value: CodedValue | null): boolean => value === null || value.value === null;
const needsValue = (field: UserField): string => `${fieldTitle(field)} needs a value.`;

/** Why a group cannot be chosen, or what to know before; null when there is nothing. */
export function groupNote(ref: GroupRef, groups: readonly CpqGroup[]): { isRefused: boolean; text: string } | null {
  const group = groups.find((one) => groupKey(one) === groupKey(ref));
  if (group?.isReadOnly === true) return { isRefused: true, text: `The group ${groupName(ref)} is read-only on CPQ.` };
  return group !== undefined && isActive(group) === false ? { isRefused: false, text: `The group ${groupName(ref)} is inactive.` } : null;
}

function groupProblems({ joins, leaves }: UserEdit, before: UserValues, wanted: UserValues, groups: readonly CpqGroup[]): string[] {
  if (before.groups === null) return wanted.groups === null ? [] : ["The groups of this user are not known, so they cannot be changed. Get the users and groups again first."];
  const notes = joins.map((group) => groupNote(group, groups)).filter((note) => note?.isRefused === true).map((note) => note?.text ?? "");
  const unaddressed = [...joins, ...leaves].filter(({ company }) => company === null).map((group) => `The company of the group ${groupName(group)} is not known, so it cannot be changed. Get the users and groups again first.`);
  return [...notes, ...unaddressed];
}

/** Why the edit cannot be sent; empty when it can. What was there before and did not change is no problem. */
export function editProblems(before: UserValues, wanted: UserValues, groups: readonly CpqGroup[]): string[] {
  const edit = editOf(before, wanted);
  const isUncertain = edit.hasPermissions && (givenOf(before.accessPermissions) === null || givenOf(wanted.accessPermissions) === null);
  return [
    ...(edit.fields.includes("email") && !isOneEmail(wanted.email) ? [ONE_EMAIL] : []),
    ...CODED_FIELDS.filter((field) => edit.fields.includes(field) && isMissing(wanted[field])).map(needsValue),
    ...groupProblems(edit, before, wanted, groups),
    ...(isUncertain ? ["The access permissions of this user are not known, so they cannot be changed."] : []),
  ];
}

// ---- warnings ----

function sharedEmailWarning(email: string | null, users: readonly CpqUser[], self: UserId | null): string[] {
  const addresses = new Set(addressesOf(email));
  const isShared = users.some((user) => (self === null || userKey(user) !== userKey(self)) && addressesOf(user.email).some((address) => addresses.has(address)));
  return isShared ? ["Another user has this email too."] : [];
}

/** To know before the edit is sent. `users` are those of the last fetch. */
export function editWarnings({ user, values }: UserForChange, wanted: UserValues, users: readonly CpqUser[]): string[] {
  const edit = editOf(values, wanted);
  const rights = rightsTurnedOn(edit, wanted);
  return [
    ...(edit.fields.includes("email") ? sharedEmailWarning(wanted.email, users, user) : []),
    ...(edit.leaves.length > 0 && wanted.groups?.length === 0 ? ["This removes the last group of this user."] : []),
    ...(rights.length > 0 ? [`This gives the user administrator rights: ${rights.join(", ")}.`] : []),
  ];
}

// ---- a new user like another one ----

/** The start of the page. `rightsOfSource` are shown there and not ticked. */
export function copyForNewUser({ user, values }: UserForChange): { user: NewUser; rightsOfSource: AdminRight[] } {
  const empty = { login: "", firstName: "", lastName: "", email: "", phone: "", externalSsoId: "" };
  const noRights = { isUserAdmin: false, isAccessAdmin: false, isApplicationAdmin: false, isProxy: false };
  const accessPermissions = givenOf(values.accessPermissions) === null ? null : values.accessPermissions;
  return { user: { ...values, ...empty, ...noRights, accessPermissions, company: user.company }, rightsOfSource: ADMIN_RIGHTS.filter((right) => values[right] === true) };
}

/** Why the new user cannot be created. `users` are those of the last fetch; CPQ is asked for the login as well. */
export function newUserProblems(user: NewUser, source: UserValues, users: readonly CpqUser[]): string[] {
  const isBlank = (text: string | null): boolean => (text ?? "").trim() === "";
  const isTaken = users.some(({ company, login }) => company === user.company && login.toLowerCase() === user.login.trim().toLowerCase());
  return [
    ...(isBlank(user.login) ? ["Login needs a value."] : user.login !== user.login.trim() ? ["Login starts or ends with a space."] : isTaken ? ["A user with this login already exists."] : []),
    ...(["firstName", "lastName"] as const).filter((field) => isBlank(user[field])).map(needsValue),
    ...(isOneEmail(user.email) ? [] : [ONE_EMAIL]),
    ...CODED_FIELDS.filter((field) => !isMissing(source[field]) && isMissing(user[field])).map(needsValue),
  ];
}

export function newUserWarnings(user: NewUser, source: UserForChange, groups: readonly CpqGroup[], users: readonly CpqUser[]): string[] {
  const { groups: sourceGroups, accessPermissions } = source.values;
  return [
    ...(user.sso === true && (user.externalSsoId ?? "").trim() === "" ? ["SSO is on and the external SSO ID is empty, so the login with SSO may not work until it is filled in."] : []),
    ...sharedEmailWarning(user.email, users, null),
    ...(user.groups ?? []).map((group) => groupNote(group, groups)?.text).filter((text) => text !== undefined),
    ...(sourceGroups === null ? ["The groups of the other user are not known, so they are not copied."] : []),
    ...(givenOf(accessPermissions) === null ? ["The access permissions of the other user are not known, so they are not copied."] : []),
  ];
}

/** The stored data with this user as CPQ has it now, so that the next fetch does not list the change. */
export function withUser(data: UsersAndGroups, user: CpqUser): UsersAndGroups {
  const isThere = data.users.some((other) => userKey(other) === userKey(user));
  return { ...data, users: isThere ? data.users.map((other) => (userKey(other) === userKey(user) ? user : other)) : [...data.users, user] };
}
