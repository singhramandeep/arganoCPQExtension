// What changed between two fetches of users and groups. The only place that decides what a change is, and its words.
//
// A change needs a value that is known in both fetches: `null` ("not known") is never compared. The result is plain JSON,
// so that it can be stored. It holds names, logins and emails: never write it to a log or give it to an AI tool.

import { counted } from "./counted.ts";
import { addressesOf, groupKey, HOST_COMPANY, isActive, isSameSite, personName, userKey } from "./cpq-users.ts";
import type { AccessPermission, AccessSegment, CodedValue, CpqGroup, CpqUser, GroupId, GroupRef, SegmentState, UsersAndGroups } from "./cpq-users.ts";
import { formatTimestamp } from "./script-status.ts";

/** In the order in which they are shown. `groupJoined` and `groupLeft` are memberships, and are told once, for the user. */
const KINDS = [
  "userAdded", "userRemoved", "userDisabled", "userEnabled", "userChanged", "groupJoined", "groupLeft", "groupAdded", "groupRemoved", "groupChanged", "accessChanged",
] as const;
export type UserChangeKind = (typeof KINDS)[number];

/** The user or group of a change. */
export interface ChangedItem {
  /** `userKey` or `groupKey`. A group whose company is not known has a key that no group of the site may have. */
  key: string;
  company: string | null;
  /** The login or the variable name. */
  id: string;
  name: string;
  /** It was there and is not any more: it has no link, and the page says "removed". */
  isRemoved: boolean;
}

export interface UserChange {
  kind: UserChangeKind;
  user: ChangedItem | null;
  group: ChangedItem | null;
  /** What happened, or the property that is different, in words. */
  what: string;
  /** The values in words; both are null when something was added or removed. */
  before: string | null;
  after: string | null;
}

export interface UserChanges {
  /** When the two fetches were made, in ISO time. */
  from: string;
  to: string;
  /** The fetches used different CPQ logins: show `OTHER_LOGIN_WARNING` first. */
  isOtherLogin: boolean;
  changes: UserChange[];
}

export const OTHER_LOGIN_WARNING =
  "This fetch used another CPQ login than the one before. CPQ sends only the users that a login may see, so users can be listed as added or removed although nothing changed on CPQ.";

// ---- values ----

/** A known value. Two values can be compared only when both are known by their code, or both by their words. */
interface Value {
  by: "code" | "words";
  key: string;
  words: string;
}
type Reader<T> = readonly [title: string, read: (row: T) => Value | null];

const inWords = (text: string): string => (text.trim() === "" ? "(empty)" : text);
const text = (value: string | null, key = value): Value | null => (value === null || key === null ? null : { by: "words", key, words: inWords(value) });
const yesNo = (value: boolean | null): Value | null => text(value === null ? null : value ? "Yes" : "No");
const time = (value: string | null): Value | null => (value === null ? null : { by: "code", key: String(Date.parse(value)), words: formatTimestamp(value) });

/** The same addresses in another order or with other capital letters are the same email. */
function email(value: string | null): Value | null {
  const addresses = addressesOf(value);
  return text(value, addresses.length > 0 ? addresses.sort().join(" ") : (value?.trim().toLowerCase() ?? null));
}

function coded(value: CodedValue | null): Value | null {
  if (value === null || value.value === null) return text(value?.label ?? null);
  const code = String(value.value);
  return { by: "code", key: code, words: inWords(value.label || code) };
}

/** The old and new value in words, or null when they are the same or cannot be compared. */
function difference(before: Value | null, after: Value | null): { before: string; after: string } | null {
  if (before === null || after === null || before.by !== after.by || before.key === after.key) return null;
  if (before.words !== after.words) return { before: before.words, after: after.words };
  return { before: `${before.words} (${before.key})`, after: `${after.words} (${after.key})` };
}

/** Last login and date modified never count. The status, groups and permissions have their own rules below. */
export type UserProperty = Exclude<keyof CpqUser, "company" | "login" | "lastLogin" | "dateModified" | "status" | "groups" | "accessPermissions">;
const USER_PROPERTIES: Readonly<Record<UserProperty, Reader<CpqUser>>> = {
  firstName: ["First name", (user) => text(user.firstName)],
  lastName: ["Last name", (user) => text(user.lastName)],
  email: ["Email", (user) => email(user.email)],
  jobTitle: ["Job title", (user) => text(user.jobTitle)],
  type: ["Type", (user) => coded(user.type)],
  isUserAdmin: ["User admin", (user) => yesNo(user.isUserAdmin)],
  isAccessAdmin: ["Access admin", (user) => yesNo(user.isAccessAdmin)],
  isApplicationAdmin: ["Application administrator", (user) => yesNo(user.isApplicationAdmin)],
  isProxy: ["Proxy", (user) => yesNo(user.isProxy)],
  sso: ["SSO", (user) => coded(user.sso)],
  externalSsoId: ["External SSO ID", (user) => text(user.externalSsoId)],
  isWebServicesOnly: ["Web services only", (user) => yesNo(user.isWebServicesOnly)],
  language: ["Language", (user) => coded(user.language)],
  currency: ["Currency", (user) => coded(user.currency)],
  timeZone: ["Time zone", (user) => coded(user.timeZone)],
  numberFormat: ["Number format", (user) => coded(user.numberFormat)],
  dateFormat: ["Date format", (user) => coded(user.dateFormat)],
  units: ["Units", (user) => coded(user.units)],
  dateAdded: ["Date added", (user) => time(user.dateAdded)],
};

/** How a property is called, here and where it is edited. */
export const userPropertyTitle = (property: UserProperty): string => USER_PROPERTIES[property][0];

/** The value of a property in words; null when it is not known. */
export const userPropertyWords = (user: CpqUser, property: UserProperty): string | null => USER_PROPERTIES[property][1](user)?.words ?? null;

const GROUP_PROPERTIES: Readonly<Record<Exclude<keyof CpqGroup, "company" | "variableName" | "access">, Reader<CpqGroup>>> = {
  name: ["Name", (group) => text(group.name)],
  type: ["Type", (group) => coded(group.type)],
  status: ["Status", (group) => coded(group.status)],
  isReadOnly: ["Read-only", (group) => yesNo(group.isReadOnly)],
};

/** A change without its user and group. */
type Row = Pick<UserChange, "kind" | "what" | "before" | "after">;

const happened = (kind: UserChangeKind, what: string): Row => ({ kind, what, before: null, after: null });

function valueRows(kind: UserChangeKind, what: string, before: Value | null, after: Value | null): Row[] {
  const values = difference(before, after);
  return values === null ? [] : [{ kind, what, ...values }];
}

const propertyRows = <T>(kind: UserChangeKind, properties: Readonly<Record<string, Reader<T>>>, before: T, after: T): Row[] =>
  Object.values(properties).flatMap(([title, read]) => valueRows(kind, title, read(before), read(after)));

// ---- finding the same thing in both fetches ----

/** What something is known by. The scope is its company or type; null when that is not known. */
interface Identity {
  scope: string | null;
  name: string;
}
interface Pair<T> {
  before: T | null;
  after: T | null;
}

function byName<T>(rows: readonly T[], identify: (row: T) => Identity): Map<string, T[]> {
  const found = new Map<string, T[]>();
  for (const row of rows) {
    const { scope, name } = identify(row);
    const same = found.get(name) ?? [];
    // CPQ can send a row twice, when something was added while the pages were read.
    if (scope === null || !same.some((other) => identify(other).scope === scope)) found.set(name, [...same, row]);
  }
  return found;
}

/** Each thing once, with its version in both fetches. The same name is enough when the scope is not known in one of them. */
function pairUp<T>(before: readonly T[], after: readonly T[], identify: (row: T) => Identity): Pair<T>[] {
  const old = byName(before, identify);
  const open = byName(after, identify);
  const take = (row: T, fits: (a: string | null, b: string | null) => boolean): T | null => {
    const { scope, name } = identify(row);
    const rows = open.get(name) ?? [];
    const at = rows.findIndex((other) => fits(scope, identify(other).scope));
    return at < 0 ? null : rows.splice(at, 1)[0];
  };
  const pairs = [...old.values()].flat().map((row): Pair<T> => ({ before: row, after: take(row, (a, b) => a === b) }));
  for (const pair of pairs) {
    if (pair.before !== null) pair.after ??= take(pair.before, (a, b) => a === null || b === null);
  }
  return [...pairs, ...[...open.values()].flat().map((row) => ({ before: null, after: row }))];
}

/**
 * The company of a group, as it can be compared. When CPQ did not say which company is the own site, that one can be in a
 * group under its real login, and `_host` in the other fetch: such a company is then not known.
 */
function companyReader({ companies }: UsersAndGroups): (company: string | null) => string | null {
  const isHostKnown = companies.some(({ login, name }) => login === HOST_COMPANY && name !== null);
  const certain = new Set(companies.filter(({ login, isHost }) => login === HOST_COMPANY || isHost === false).map(({ login }) => login));
  return (company) => (company !== null && (isHostKnown || certain.has(company)) ? company : null);
}

/** Two fetches, with what is needed to compare them. */
interface Comparison {
  before: UsersAndGroups;
  after: UsersAndGroups;
  /** Whether a company is in both fetches. One that is not known is, when the fetches have the same companies. */
  isCompared: (company: string | null) => boolean;
  pairGroups: <T extends GroupId>(before: readonly T[], after: readonly T[]) => Pair<T>[];
  /** Whether a group was on the site at the first fetch and is not at the second. */
  isGroupGone: (group: GroupId) => boolean;
}

function comparisonOf(before: UsersAndGroups, after: UsersAndGroups): Comparison {
  const [old, now] = [before, after].map(({ companies }) => new Set(companies.map(({ login }) => login)));
  const isSame = old.size === now.size && [...old].every((login) => now.has(login));
  const [oldCompany, newCompany] = [companyReader(before), companyReader(after)];
  const pairGroups: Comparison["pairGroups"] = (first, second) => {
    const isOld = new Set<GroupId>(first);
    return pairUp(first, second, (group) => ({ scope: (isOld.has(group) ? oldCompany : newCompany)(group.company), name: group.variableName }));
  };
  const gone = pairGroups<GroupId>(before.groups, after.groups).flatMap((pair) => (pair.after === null && pair.before !== null ? [groupKey(pair.before)] : []));
  const goneKeys = new Set(gone);
  return {
    before,
    after,
    isCompared: (company) => (company === null ? isSame : old.has(company) && now.has(company)),
    pairGroups,
    isGroupGone: (group) => goneKeys.has(groupKey(group)),
  };
}

// ---- users ----

function userItem(user: CpqUser, isRemoved: boolean): ChangedItem {
  return { key: userKey(user), company: user.company, id: user.login, name: personName(user), isRemoved };
}

const groupItem = (group: GroupRef | CpqGroup, isRemoved: boolean): ChangedItem => ({
  key: groupKey(group), company: group.company, id: group.variableName, name: group.name || group.variableName, isRemoved,
});

function statusRows(before: CpqUser, after: CpqUser): Row[] {
  const [was, is] = [isActive(before), isActive(after)];
  const [kind, what]: [UserChangeKind, string] =
    was === true && is === false ? ["userDisabled", "Disabled"] : was === false && is === true ? ["userEnabled", "Enabled"] : ["userChanged", "Status"];
  return valueRows(kind, what, coded(before.status), coded(after.status));
}

const PERMISSION_TYPES: Readonly<Record<string, string>> = { productFamily: "product family", supportedProductFamily: "supported product family", dataTableFolder: "data table folder" };

/** What an access permission is for, in words. */
export const permissionTypeWords = (type: string): string => PERMISSION_TYPES[type] ?? type;

function permissionTitle({ type, name, variableName }: AccessPermission): string {
  return `Access permission ${name || variableName}${type === null ? "" : ` (${permissionTypeWords(type)})`}`;
}

/** A permission that is not in a list that is known is not given. */
function permissionRows(before: CpqUser, after: CpqUser): Row[] {
  if (before.accessPermissions === null || after.accessPermissions === null) return [];
  const given = (permission: AccessPermission | null): Value | null => yesNo(permission === null ? false : permission.hasAccess);
  return pairUp(before.accessPermissions, after.accessPermissions, ({ type, variableName }) => ({ scope: type, name: variableName })).flatMap((pair) => {
    const permission = pair.after ?? pair.before;
    return permission === null ? [] : valueRows("userChanged", permissionTitle(permission), given(pair.before), given(pair.after));
  });
}

function membershipChanges(before: CpqUser, after: CpqUser, { pairGroups, isGroupGone }: Comparison): UserChange[] {
  if (before.groups === null || after.groups === null) return [];
  const user = userItem(after, false);
  return pairGroups(before.groups, after.groups).flatMap((pair): UserChange[] => {
    if (pair.before === null && pair.after !== null) return [{ ...happened("groupJoined", "Added to group"), user, group: groupItem(pair.after, false) }];
    if (pair.after === null && pair.before !== null) return [{ ...happened("groupLeft", "Removed from group"), user, group: groupItem(pair.before, isGroupGone(pair.before)) }];
    return [];
  });
}

/** A user who was added or removed is one change: the groups and properties that come or go with them are not listed. */
function userChanges(comparison: Comparison): UserChange[] {
  const compared = ({ users }: UsersAndGroups): CpqUser[] => users.filter(({ company }) => comparison.isCompared(company));
  return pairUp(compared(comparison.before), compared(comparison.after), ({ company, login }) => ({ scope: company, name: login })).flatMap(({ before, after }) => {
    if (after === null) return before === null ? [] : [{ ...happened("userRemoved", "User removed"), user: userItem(before, true), group: null }];
    const user = userItem(after, false);
    if (before === null) return [{ ...happened("userAdded", "User added"), user, group: null }];
    const rows = [...statusRows(before, after), ...propertyRows("userChanged", USER_PROPERTIES, before, after), ...permissionRows(before, after)];
    return [...rows.map((row) => ({ ...row, user, group: null })), ...membershipChanges(before, after, comparison)];
  });
}

// ---- groups ----

export const STATE_WORDS: Readonly<Record<SegmentState, string>> = { on: "On", partly: "Partly", off: "Off" };

/** A segment above one that changed is not listed: its state only follows. One that is in one version only is not known in the other. */
function segmentRows(before: readonly AccessSegment[], after: readonly AccessSegment[], above: readonly string[] = []): Row[] {
  const old = new Map(before.map((segment) => [segment.variableName, segment]));
  const state = ({ state: value }: AccessSegment): Value | null => text(value === null ? null : STATE_WORDS[value]);
  return after.flatMap((segment) => {
    const was = old.get(segment.variableName);
    if (was === undefined) return [];
    const path = [...above, segment.title || segment.variableName];
    const below = segmentRows(was.segments, segment.segments, path);
    return below.length > 0 ? below : valueRows("accessChanged", `Access to ${path.join(" > ")}`, state(was), state(segment));
  });
}

function groupChanges({ before: old, after: now, pairGroups, isCompared }: Comparison): UserChange[] {
  const [oldCompany, newCompany] = [companyReader(old), companyReader(now)];
  return pairGroups(old.groups, now.groups).flatMap(({ before, after }) => {
    if (!isCompared(newCompany(after?.company ?? null) ?? oldCompany(before?.company ?? null))) return [];
    if (after === null) return before === null ? [] : [{ ...happened("groupRemoved", "Group removed"), user: null, group: groupItem(before, true) }];
    const group = groupItem(after, false);
    if (before === null) return [{ ...happened("groupAdded", "Group added"), user: null, group }];
    const access = before.access === null || after.access === null ? [] : segmentRows(before.access.segments, after.access.segments);
    return [...propertyRows("groupChanged", GROUP_PROPERTIES, before, after), ...access].map((row) => ({ ...row, user: null, group }));
  });
}

// ---- the summary ----

const nameIn = ({ user, group }: UserChange): string => (user ?? group)?.name ?? "";

/** What changed since the fetch before this one, or null for the first fetch of a site, which has nothing to compare with. */
export function changesBetween(before: UsersAndGroups | null, after: UsersAndGroups): UserChanges | null {
  if (before === null || !isSameSite(before, after)) return null;
  const comparison = comparisonOf(before, after);
  const changes = [...userChanges(comparison), ...groupChanges(comparison)];
  changes.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || nameIn(a).localeCompare(nameIn(b)));
  return { from: before.fetchedAt, to: after.fetchedAt, isOtherLogin: before.fetchedBy !== after.fetchedBy, changes };
}

// ---- reading a stored summary ----

type Raw = Record<string, unknown>;
const isRecord = (raw: unknown): raw is Raw => typeof raw === "object" && raw !== null && !Array.isArray(raw);
const isTextOrNull = (raw: unknown): boolean => raw === null || typeof raw === "string";
const isTime = (raw: unknown): boolean => typeof raw === "string" && !Number.isNaN(Date.parse(raw));
const isItem = (raw: unknown): boolean =>
  isRecord(raw) && [raw.key, raw.id, raw.name].every((text) => typeof text === "string") && isTextOrNull(raw.company) && typeof raw.isRemoved === "boolean";

/** Every change is about a user, a group or both. */
function isChange(raw: unknown): boolean {
  if (!isRecord(raw) || !KINDS.some((kind) => kind === raw.kind) || typeof raw.what !== "string") return false;
  const items = [raw.user, raw.group].filter((item) => item !== null);
  return items.length > 0 && items.every(isItem) && isTextOrNull(raw.before) && isTextOrNull(raw.after);
}

/** A summary as it was stored; null when it is damaged or from a newer version. */
export function readUserChanges(raw: unknown): UserChanges | null {
  if (!isRecord(raw) || !isTime(raw.from) || !isTime(raw.to) || typeof raw.isOtherLogin !== "boolean") return null;
  return Array.isArray(raw.changes) && raw.changes.every(isChange) ? (raw as unknown as UserChanges) : null;
}

/** Only access: found when groups were read again, and not by a fetch, which does not read it. */
export const isAccessOnly = ({ changes }: Pick<UserChanges, "changes">): boolean => changes.length > 0 && changes.every(({ kind }) => kind === "accessChanged");

export const hasChanges = ({ changes }: Pick<UserChanges, "changes">): boolean => changes.length > 0;

/** `3 added, 1 disabled, 5 group changes`, or `No changes`. A user or group with several other properties counts once. */
export function totalsLine({ changes }: Pick<UserChanges, "changes">): string {
  const of = (...kinds: UserChangeKind[]): UserChange[] => changes.filter(({ kind }) => kinds.includes(kind));
  const different = (kind: UserChangeKind): number => new Set(of(kind).map(({ user, group }) => (user ?? group)?.key)).size;
  const users: [number, string][] = [
    [of("userAdded").length, "added"],
    [of("userRemoved").length, "removed"],
    [of("userDisabled").length, "disabled"],
    [of("userEnabled").length, "enabled"],
    [different("userChanged"), "changed"],
  ];
  const groups: [number, string, string][] = [
    [of("groupJoined", "groupLeft").length, "group change", "group changes"],
    [of("groupAdded").length, "group added", "groups added"],
    [of("groupRemoved").length, "group removed", "groups removed"],
    [different("groupChanged"), "group edited", "groups edited"],
    [of("accessChanged").length, "access change", "access changes"],
  ];
  const parts = [...users.map(([n, word]): [number, string, string] => [n, word, word]), ...groups].filter(([n]) => n > 0);
  return parts.length === 0 ? "No changes" : parts.map(([n, one, many]) => counted(n, one, many)).join(", ");
}
