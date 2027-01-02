// The lists of the Users and Groups page: the numbers above them, the filters, the order and the limit. This module alone
// decides which users and groups a filter shows. A value that is not known never counts as "no", "never" or "empty". Pure.

import { byText, codedWords, companyTitle, NOT_KNOWN } from "./user-directory.ts";
import type { GroupRow, UserDirectory, UserRow } from "./user-directory.ts";
import type { AccessPermission } from "./cpq-users.ts";
import { permissionTypeWords } from "./user-changes.ts";
import { SHOWN_LIMIT } from "./search-table.ts";
import type { ReferenceLevel, ScriptReference, UserReferences } from "./user-references.ts";

export { SHOWN_LIMIT };

const DAY_MS = 24 * 60 * 60 * 1000;
/** A longer row of numbers is cut, with Show all. */
export const SUMMARY_LIMIT = 10;

/** What a list is searched with, next to its rows. */
export interface SearchContext {
  /** Null while the scripts are searched, and when that failed. */
  references: UserReferences | null;
  now: number;
}

// ---- filters ----

/** The choices of a filter with a fixed list; "" is every row. */
export const ADMIN_CHOICES = { any: "Any administrator right", isUserAdmin: "User admin", isAccessAdmin: "Access admin", isApplicationAdmin: "Application administrator", isProxy: "Proxy", none: "No administrator right" } as const;
export const YES_NO = { yes: "Yes", no: "No" } as const;
export const SSO_CHOICES = { SSO_ENABLED: "On", NOT_ENABLED: "Off" } as const;
export const LAST_LOGIN_CHOICES = { 30: "More than 30 days ago", 90: "More than 90 days ago", 180: "More than 180 days ago", never: "Never", "90OrNever": "More than 90 days ago or never" } as const;
export const USE_CHOICES = { used: "Used in BML", possible: "Possible in BML", none: "No reference found" } as const;
export const SIZE_CHOICES = { 0: "Empty", "1-5": "1 to 5", "6-20": "6 to 20", "21-": "More than 20" } as const;
/** `yes` and `no` are active and not active; another value is the word of CPQ. */
const ACTIVE = "yes";
const INACTIVE = "no";

type Choice<T> = keyof T | "";

export interface UserFilters {
  text: string;
  type: string;
  status: string;
  domain: string;
  /** A `groupKey`. */
  group: string;
  admin: Choice<typeof ADMIN_CHOICES>;
  /** A `permissionKey`. */
  access: string;
  company: string;
  timeZone: string;
  sso: Choice<typeof SSO_CHOICES>;
  webServices: Choice<typeof YES_NO>;
  lastLogin: `${Choice<typeof LAST_LOGIN_CHOICES>}`;
  use: Choice<typeof USE_CHOICES>;
  severalEmails: boolean;
  sameEmail: boolean;
  noGroup: boolean;
}

export interface GroupFilters {
  text: string;
  type: string;
  status: string;
  company: string;
  size: `${Choice<typeof SIZE_CHOICES>}`;
  /** The key of a `SegmentPlace`. */
  segment: string;
  use: Choice<typeof USE_CHOICES>;
}

export const NO_USER_FILTERS: UserFilters = {
  text: "", type: "", status: "", domain: "", group: "", admin: "", access: "", company: "", timeZone: "", sso: "", webServices: "", lastLogin: "", use: "",
  severalEmails: false, sameEmail: false, noGroup: false,
};
export const NO_GROUP_FILTERS: GroupFilters = { text: "", type: "", status: "", company: "", size: "", segment: "", use: "" };

/** Who can log in and did not for a long time, and who cannot log in. The page has a button for each. */
export const NOT_ACTIVE_LATELY: Partial<UserFilters> = { status: ACTIVE, lastLogin: "90OrNever" };
export const INACTIVE_USERS: Partial<UserFilters> = { status: INACTIVE };

const FIXED: Readonly<Record<string, object>> = { admin: ADMIN_CHOICES, sso: SSO_CHOICES, webServices: YES_NO, lastLogin: LAST_LOGIN_CHOICES, use: USE_CHOICES, size: SIZE_CHOICES };

/** Filters from the page, which can send anything. */
function parsed<F extends object>(none: F, raw: unknown): F {
  const given = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const valueOf = (name: string, empty: unknown): unknown => {
    const value = Object.hasOwn(given, name) ? given[name] : empty;
    if (typeof value !== typeof empty) return empty;
    return Object.hasOwn(FIXED, name) && !Object.hasOwn(FIXED[name], String(value)) ? empty : value;
  };
  return Object.fromEntries(Object.entries(none).map(([name, empty]) => [name, valueOf(name, empty)])) as F;
}

export const parseUserFilters = (raw: unknown): UserFilters => parsed(NO_USER_FILTERS, raw);
export const parseGroupFilters = (raw: unknown): GroupFilters => parsed(NO_GROUP_FILTERS, raw);

const permissionKey = ({ type, variableName }: AccessPermission): string => JSON.stringify([type, variableName]);

function hasStatus({ isActive, status }: { isActive?: boolean | null; status: string }, wanted: string): boolean {
  return wanted === ACTIVE ? isActive === true : wanted === INACTIVE ? isActive === false : status === wanted;
}

function hasAdminRight({ user }: UserRow, wanted: Exclude<UserFilters["admin"], "">): boolean {
  const rights = [user.isUserAdmin, user.isAccessAdmin, user.isApplicationAdmin, user.isProxy];
  if (wanted === "any") return rights.includes(true);
  return wanted === "none" ? rights.every((right) => right === false) : user[wanted] === true;
}

function hasLastLogin({ lastLogin }: UserRow, wanted: Exclude<UserFilters["lastLogin"], "">, now: number): boolean {
  if (wanted === "never" || lastLogin === "never") return lastLogin === "never" && (wanted === "never" || wanted === "90OrNever");
  return lastLogin !== null && lastLogin < now - Number.parseInt(wanted, 10) * DAY_MS;
}

/** How certain it is that a script names it; null while that is not known. */
export function useOf(references: ReadonlyMap<string, readonly ScriptReference[]> | undefined, key: string): ReferenceLevel | "none" | null {
  if (references === undefined) return null;
  const found = references.get(key) ?? [];
  return found.length === 0 ? "none" : found.some(({ level }) => level === "used") ? "used" : "possible";
}

/** The test of each filter. It is asked only when the filter is set. */
type Tests<Row, F> = { [K in keyof F]: (row: Row, wanted: Exclude<F[K], "" | false>, context: SearchContext) => boolean };

const USER_TESTS: Tests<UserRow, UserFilters> = {
  text: (row, wanted) => row.searched.includes(wanted.trim().toLowerCase()),
  type: (row, wanted) => row.type === wanted,
  status: hasStatus,
  domain: (row, wanted) => row.domains.includes(wanted),
  group: (row, wanted) => row.groups?.has(wanted) === true,
  admin: hasAdminRight,
  access: ({ user }, wanted) => user.accessPermissions?.some((permission) => permission.hasAccess === true && permissionKey(permission) === wanted) === true,
  company: ({ user }, wanted) => user.company === wanted,
  timeZone: (row, wanted) => row.timeZone === wanted,
  sso: ({ user }, wanted) => user.sso?.value === wanted,
  webServices: ({ user }, wanted) => user.isWebServicesOnly === (wanted === "yes"),
  lastLogin: (row, wanted, { now }) => hasLastLogin(row, wanted, now),
  use: ({ key }, wanted, { references }) => useOf(references?.users, key) === wanted,
  severalEmails: (row) => row.hasSeveralEmails,
  sameEmail: (row) => row.sharesEmail,
  noGroup: ({ groups }) => groups?.size === 0,
};

function hasSize({ members, isComplete }: GroupRow, wanted: string): boolean {
  const [from, to] = wanted === "0" ? [0, 0] : wanted.split("-").map((end) => (end === "" ? Infinity : Number(end)));
  // With more users than are known, a group can only be certain to have at least so many.
  return members.length >= from && members.length <= to && (isComplete || to === Infinity);
}

const GROUP_TESTS: Tests<GroupRow, GroupFilters> = {
  text: (row, wanted) => row.searched.includes(wanted.trim().toLowerCase()),
  type: (row, wanted) => row.type === wanted,
  status: (row, wanted) => row.status === wanted,
  company: ({ group }, wanted) => (group.company ?? NOT_KNOWN) === wanted,
  size: hasSize,
  segment: ({ segments }, wanted) => segments?.some(({ key, state }) => key === wanted && (state === "on" || state === "partly")) === true,
  use: ({ key }, wanted, { references }) => useOf(references?.groups, key) === wanted,
};

function filtered<Row, F extends object>(rows: readonly Row[], filters: F, tests: Tests<Row, F>, context: SearchContext): Row[] {
  const set = (Object.keys(tests) as (keyof F)[]).filter((name) => filters[name] !== "" && filters[name] !== false);
  return rows.filter((row) => set.every((name) => tests[name](row, filters[name] as never, context)));
}

// ---- order ----

export const USER_COLUMNS = { name: "Name", login: "Login", email: "Email", type: "Type", status: "Status", groups: "Groups", lastLogin: "Last login", timeZone: "Time zone" } as const;
export type UserColumn = keyof typeof USER_COLUMNS;
export const GROUP_COLUMNS = { name: "Name", variableName: "Variable name", type: "Type", status: "Status", users: "Users", use: "Used in BML" } as const;
export type GroupColumn = keyof typeof GROUP_COLUMNS;

export interface Sort<Column> {
  column: Column;
  isDown: boolean;
}
export interface ListView<F, Column> {
  filters: F;
  sort: Sort<Column>;
}
export type UserView = ListView<UserFilters, UserColumn>;
export type GroupView = ListView<GroupFilters, GroupColumn>;

export const NEW_USER_VIEW: UserView = { filters: NO_USER_FILTERS, sort: { column: "name", isDown: false } };
export const NEW_GROUP_VIEW: GroupView = { filters: NO_GROUP_FILTERS, sort: { column: "name", isDown: false } };

/** The two buttons above the users. A button without an order of its own leaves the one of the table. */
export const ACTIVITY_BUTTONS = {
  inactive: { label: "Inactive users", filters: INACTIVE_USERS, sort: null },
  notLately: { label: "Not active lately", filters: NOT_ACTIVE_LATELY, sort: { column: "lastLogin", isDown: false } },
} as const satisfies Record<string, { label: string; filters: Partial<UserFilters>; sort: Sort<UserColumn> | null }>;
export type ActivityButton = keyof typeof ACTIVITY_BUTTONS;

const activityFilters = (name: ActivityButton): UserFilters => ({ ...NO_USER_FILTERS, ...ACTIVITY_BUTTONS[name].filters });

/** True when exactly the filters of this button are set, however they were set. */
export function isActivityShown({ filters }: UserView, name: ActivityButton): boolean {
  const wanted = activityFilters(name);
  return (Object.keys(wanted) as (keyof UserFilters)[]).every((filter) => filters[filter] === wanted[filter]);
}

/** Sets only the filters of the button. A second click takes them away, with the order that the button set. */
export function withActivity(view: UserView, name: ActivityButton): UserView {
  const { sort } = ACTIVITY_BUTTONS[name];
  if (isActivityShown(view, name)) return { filters: NO_USER_FILTERS, sort: sort === null ? view.sort : NEW_USER_VIEW.sort };
  return { filters: activityFilters(name), sort: sort ?? view.sort };
}

export const activityCount = ({ users }: Pick<UserDirectory, "users">, name: ActivityButton, context: SearchContext): number => filtered(users, activityFilters(name), USER_TESTS, context).length;

const COLUMNS_DOWN_FIRST: readonly string[] = ["groups", "lastLogin", "users", "use"];

/** The first click sorts up, but numbers and dates down: the highest and the newest first. */
export function withColumn<F, Column extends string>(view: ListView<F, Column>, column: Column): ListView<F, Column> {
  const isDown = view.sort.column === column ? !view.sort.isDown : COLUMNS_DOWN_FIRST.includes(column);
  return { ...view, sort: { column, isDown } };
}

/** What a column sorts by. Null is not known or empty, and comes last in both directions. */
type SortValue = string | number | null;

const wordsOrNull = (words: string): string | null => (words === NOT_KNOWN ? null : words);

function userValue(row: UserRow, column: UserColumn): SortValue {
  if (column === "name") return row.name;
  if (column === "login") return row.user.login;
  if (column === "email") return row.user.email || null;
  if (column === "groups") return row.groups?.size ?? null;
  // Never is longer ago than every date.
  if (column === "lastLogin") return row.lastLogin === "never" ? -Infinity : row.lastLogin;
  return wordsOrNull(row[column]);
}

function groupValue({ references }: SearchContext): (row: GroupRow, column: GroupColumn) => SortValue {
  return (row, column) => {
    if (column === "name") return row.name;
    if (column === "variableName") return row.group.variableName;
    if (column === "users") return row.members.length;
    if (column !== "use") return wordsOrNull(row[column]);
    const use = useOf(references?.groups, row.key);
    return use === null ? null : ["none", "possible", "used"].indexOf(use);
  };
}

function sorted<Row extends { key: string; name: string }, Column>(rows: readonly Row[], { column, isDown }: Sort<Column>, valueOf: (row: Row, column: Column) => SortValue): Row[] {
  const compare = (a: SortValue, b: SortValue): number => {
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    const order = a === b ? 0 : typeof a === "number" && typeof b === "number" ? a - b : byText(String(a), String(b));
    return isDown ? -order : order;
  };
  const keyed = rows.map((row) => ({ row, value: valueOf(row, column) }));
  return keyed.sort((a, b) => compare(a.value, b.value) || byText(a.row.name, b.row.name) || (a.row.key < b.row.key ? -1 : 1)).map(({ row }) => row);
}

/** Every user that the filters leave, in the order of the table. The page shows the first `SHOWN_LIMIT`. */
export const visibleUsers = ({ users }: Pick<UserDirectory, "users">, { filters, sort }: UserView, context: SearchContext): UserRow[] =>
  sorted(filtered(users, filters, USER_TESTS, context), sort, userValue);

export const visibleGroups = ({ groups }: Pick<UserDirectory, "groups">, { filters, sort }: GroupView, context: SearchContext): GroupRow[] =>
  sorted(filtered(groups, filters, GROUP_TESTS, context), sort, groupValue(context));

// ---- choices of the filters ----

export interface Option {
  value: string;
  label: string;
}

const optionsOf = (values: Iterable<string>, labelOf = (value: string): string => value): Option[] =>
  [...new Set(values)].map((value) => ({ value, label: labelOf(value) })).sort((a, b) => byText(a.label, b.label));
/** With one company there is nothing to choose. */
const companyOptions = (directory: UserDirectory, companies: readonly (string | null)[]): Option[] =>
  optionsOf(companies.map((company) => company ?? NOT_KNOWN), (company) => (company === NOT_KNOWN ? NOT_KNOWN : companyTitle(directory, company)));

/** Active and Inactive, and the words of CPQ where there are more of them. */
function statusOptions(users: readonly UserRow[]): Option[] {
  const others = new Set(users.filter(({ isActive }) => isActive !== true).map(({ status }) => status));
  return [{ value: ACTIVE, label: "Active" }, { value: INACTIVE, label: "Inactive" }, ...(others.size > 1 || users.some(({ isActive }) => isActive === null) ? optionsOf(others, (word) => `CPQ: ${word}`) : [])];
}

function accessOptions(users: readonly UserRow[]): Option[] {
  const labels = new Map(users.flatMap(({ user }) => (user.accessPermissions ?? []).map((permission) => [permissionKey(permission), `${permission.name || permission.variableName}${permission.type === null ? "" : ` (${permissionTypeWords(permission.type)})`}`] as const)));
  return optionsOf(labels.keys(), (key) => labels.get(key) ?? key);
}

function groupOptions(directory: UserDirectory): Option[] {
  const names = directory.groups.map(({ name }) => name);
  const isTwice = new Set(names.filter((name, at) => names.indexOf(name) !== at));
  return directory.groups.map(({ key, name, group }) => ({ value: key, label: isTwice.has(name) ? `${name} (${group.variableName}, ${companyTitle(directory, group.company)})` : name }));
}

/** The filters whose choices come from the data. */
export type UserOptions = Readonly<Record<"type" | "status" | "domain" | "timeZone" | "group" | "access" | "company", Option[]>>;
export type GroupOptions = Readonly<Record<"type" | "status" | "company" | "segment", Option[]>>;

/** The segments of every group whose access was loaded. */
function segmentOptions({ groups }: UserDirectory): Option[] {
  const labels = new Map(groups.flatMap(({ segments }) => (segments ?? []).map(({ key, label }) => [key, label] as const)));
  return optionsOf(labels.keys(), (key) => labels.get(key) ?? key);
}

export const userOptions = (directory: UserDirectory): UserOptions => ({
  type: optionsOf(directory.users.map(({ type }) => type)),
  status: statusOptions(directory.users),
  domain: optionsOf(directory.users.flatMap(({ domains }) => domains)),
  timeZone: optionsOf(directory.users.map(({ timeZone }) => timeZone)),
  group: groupOptions(directory),
  access: accessOptions(directory.users),
  company: companyOptions(directory, directory.users.map(({ user }) => user.company)),
});

export const groupFilterOptions = (directory: UserDirectory): GroupOptions => ({
  type: optionsOf(directory.groups.map(({ type }) => type)),
  status: optionsOf(directory.groups.map(({ status }) => status)),
  company: companyOptions(directory, directory.groups.map(({ group }) => group.company)),
  segment: segmentOptions(directory),
});

// ---- summary ----

/** A number above the list, of everything and not only of what the filters show. A click sets exactly its filters. */
export interface SummaryNumber<F> {
  label: string;
  /** Null while it is not known. */
  count: number | null;
  filters: Partial<F>;
}
export interface SummaryRow<F> {
  title: string;
  numbers: SummaryNumber<F>[];
}

/** One number for each value, the highest first. */
function numbersOf<F>(values: readonly string[], filtersOf: (value: string) => Partial<F>): SummaryNumber<F>[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([a, x], [b, y]) => y - x || byText(a, b)).map(([label, count]) => ({ label, count, filters: filtersOf(label) }));
}

type Counted<F> = readonly [label: string, filters: Partial<F>];
const needsReferences = (filters: Partial<UserFilters> | Partial<GroupFilters>): boolean => filters.use !== undefined;

export function userSummary(directory: UserDirectory, context: SearchContext): SummaryRow<UserFilters>[] {
  const { users } = directory;
  const count = ([label, filters]: Counted<UserFilters>): SummaryNumber<UserFilters> => ({
    label,
    count: needsReferences(filters) && context.references === null ? null : filtered(users, { ...NO_USER_FILTERS, ...filters }, USER_TESTS, context).length,
    filters,
  });
  const all: Counted<UserFilters>[] = [["All users", {}], ["Active", { status: ACTIVE }], ["Inactive", INACTIVE_USERS], ["Never logged in", { lastLogin: "never" }]];
  const marks: Counted<UserFilters>[] = [["Several emails", { severalEmails: true }], ["Same email", { sameEmail: true }], ["Used in BML", { use: "used" }], ["Possible in BML", { use: "possible" }]];
  return [
    { title: "Users", numbers: all.map(count) },
    { title: "Types", numbers: numbersOf(users.map(({ type }) => type), (type) => ({ type })) },
    { title: "Email domains", numbers: numbersOf(users.flatMap(({ domains }) => domains), (domain) => ({ domain })) },
    { title: "To look at", numbers: marks.map(count) },
  ];
}

export function groupSummary({ groups }: Pick<UserDirectory, "groups">, context: SearchContext): SummaryRow<GroupFilters>[] {
  const count = ([label, filters]: Counted<GroupFilters>): SummaryNumber<GroupFilters> => ({
    label,
    count: needsReferences(filters) && context.references === null ? null : filtered(groups, { ...NO_GROUP_FILTERS, ...filters }, GROUP_TESTS, context).length,
    filters,
  });
  const all: Counted<GroupFilters>[] = [["All groups", {}], ["Empty", { size: "0" }], ["Used in BML", { use: "used" }], ["Possible in BML", { use: "possible" }]];
  return [
    { title: "Groups", numbers: all.map(count) },
    { title: "Types", numbers: numbersOf(groups.map(({ type }) => type), (type) => ({ type })) },
  ];
}

/** The addresses that some of these users share, each with everybody who has it. */
export function sharedAmong({ shared }: Pick<UserDirectory, "shared">, rows: readonly UserRow[]): [address: string, users: readonly UserRow[]][] {
  const keys = new Set(rows.map(({ key }) => key));
  return [...shared].filter(([, same]) => same.some(({ key }) => keys.has(key)));
}
