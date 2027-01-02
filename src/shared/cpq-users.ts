// CPQ users, user groups, companies and access segments: the stored shape, the keys, emails, and the only place that knows
// what CPQ sends and how it is asked. Nothing here calls CPQ.
//
// `null` always means "not known": CPQ did not send it, or sent something that cannot be read. It is never "empty" or "no".

import { cpqRestBase, isRecord } from "./environments.ts";
import type { RestSite } from "./environments.ts";

/** How CPQ writes the company of the site itself, in addresses and in groups. */
export const HOST_COMPANY = "_host";

/** A value of a list in CPQ, such as a type or a time zone. */
export interface CodedValue {
  value: string | number | null;
  label: string | null;
}

export interface CpqCompany {
  /** What goes in an address; `HOST_COMPANY` for the own site. */
  login: string;
  name: string | null;
  /** Null for a listed company that can be the own site, which is then in the list twice. */
  isHost: boolean | null;
}

/** A group named with a user. CPQ does not send its company there, so that can be unknown. */
export interface GroupRef {
  company: string | null;
  variableName: string;
  name: string | null;
}

export interface AccessPermission {
  /** `productFamily`, `supportedProductFamily` or `dataTableFolder`. */
  type: string | null;
  variableName: string;
  name: string | null;
  hasAccess: boolean | null;
}

/** As CPQ sends the time; `never` when CPQ sent an empty one. */
export type LastLogin = { at: string } | "never" | null;

export interface CpqUser {
  company: string;
  login: string;
  firstName: string | null;
  lastName: string | null;
  /** As it was typed; it can hold several addresses, see `addressesOf`. */
  email: string | null;
  jobTitle: string | null;
  externalSsoId: string | null;
  type: CodedValue | null;
  status: CodedValue | null;
  sso: CodedValue | null;
  language: CodedValue | null;
  currency: CodedValue | null;
  timeZone: CodedValue | null;
  numberFormat: CodedValue | null;
  dateFormat: CodedValue | null;
  units: CodedValue | null;
  isUserAdmin: boolean | null;
  isAccessAdmin: boolean | null;
  isApplicationAdmin: boolean | null;
  isProxy: boolean | null;
  isWebServicesOnly: boolean | null;
  dateAdded: string | null;
  dateModified: string | null;
  lastLogin: LastLogin;
  /** An empty list is a user without a group; null is not. */
  groups: GroupRef[] | null;
  accessPermissions: AccessPermission[] | null;
}

export type SegmentState = "on" | "partly" | "off";

export interface AccessSegment {
  variableName: string;
  title: string | null;
  state: SegmentState | null;
  segments: AccessSegment[];
}

export interface CpqGroup {
  company: string | null;
  variableName: string;
  name: string | null;
  type: CodedValue | null;
  status: CodedValue | null;
  isReadOnly: boolean | null;
  /** The segments and when they were read; null until the user asks for them. */
  access: { readAt: string; segments: AccessSegment[] } | null;
}

/** What is stored for one environment. */
export interface UsersAndGroups {
  version: 1;
  /** ISO time. */
  fetchedAt: string;
  /** The CPQ login of the fetch, because CPQ sends only the users that a login may see. */
  fetchedBy: string;
  /** `siteIdOf` of the address that was asked. Missing in a file from before it was stored: then it is not known. */
  site?: string;
  companies: CpqCompany[];
  users: CpqUser[];
  groups: CpqGroup[];
}

/** Everything that CPQ sends about one user. Shown once and never stored. */
export type UserDetails = Readonly<Record<string, unknown>>;

export type UserId = Pick<CpqUser, "company" | "login">;
export type GroupId = Pick<CpqGroup, "company" | "variableName">;

export const userKey = ({ company, login }: UserId): string => JSON.stringify([company, login]);
export const groupKey = ({ company, variableName }: GroupId): string => JSON.stringify([company, variableName]);
export const permissionKey = ({ type, variableName }: Pick<AccessPermission, "type" | "variableName">): string => JSON.stringify([type, variableName]);

// ---------------------------------------------------------------------------------------------------------------------
// What CPQ is asked and what it sends. EVERY ASSUMPTION ABOUT CPQ IS BETWEEN THIS LINE AND THE NEXT ONE.
// From Oracle's documentation (v19, read on 2027-01-02), NOT tried on a real site (ticket 1). Oracle's sample and its
// schema differ in places; both forms are then read.
//
//  1. `fields` and `expand` work together when `fields` also names what is expanded. If not, groups come back as "not known".
//  2. A `limit` of 1,000 works (documented as the maximum). A smaller page also works, because the offset follows the rows.
//  3. A refused `expand` is answered with 400. Oracle gives access permissions only when Administrator Groups are off.
//  4. `/companies` does not mark the host company. `/companies/_host` gives its real login.
//  5. A group names the host company `_host`; its real login is read as the same company.
//  6. The groups of a user have no company. It is filled in when only one group of the site has that variable name.
//  7. The users of a group have no company. Two companies can have the same login, so such a user stays "not known".
//  8. A field that is missing is "not known". Oracle does not say that CPQ leaves out empty fields, or what it sends for a
//     user who never logged in; only a last login that is sent empty is read as "never".
//  9. Status 1 is active. Every other number is not.
// 10. A parent segment without a tick can have only ticked ones below it, so without `status` its state can be "not known".
// 11. The segments of a group and one user come in one answer, without pages.
// 12. A list inside a user can be cut off. Groups count as known unless CPQ says that there are more, because only what is
//     different is sent. Access permissions replace the whole list, so before a change CPQ must say that it sent all of them.

/** The properties of a user that are asked for. Phone, fax, billing and shipping details are left out on purpose. */
const USER_FIELDS = [
  "login", "firstName", "lastName", "email", "jobTitle", "type", "status", "isUserAdminPermEnabled", "isAccessAdminPermEnabled", "isApplicationAdminPermEnabled",
  "isProxyPermEnabled", "enabledForSso", "externalSsoId", "isWebServicesOnly", "language", "currency", "timeZone", "numberFormat", "dateFormat", "units",
  "dateAdded", "dateModified", "lastLogin",
] as const;

/** What is asked for with the users. When CPQ refuses one (400), the next one is tried. */
export const USER_EXPANSIONS: readonly (readonly string[])[] = [["groups", "accessPermissions"], ["groups"], []];

const part = encodeURIComponent;
const paged = (offset: number, limit: number): string => `offset=${offset}&limit=${limit}&totalResults=true`;
const companyUrl = (site: RestSite, company: string): string => `${cpqRestBase(site)}/companies/${part(company)}`;

export const companiesUrl = (site: RestSite, offset: number, limit: number): string => `${cpqRestBase(site)}/companies?${paged(offset, limit)}`;
export const hostCompanyUrl = (site: RestSite): string => companyUrl(site, HOST_COMPANY);
export const groupsUrl = (site: RestSite, offset: number, limit: number): string => `${cpqRestBase(site)}/groups?${paged(offset, limit)}`;
export const userUrl = (site: RestSite, { company, login }: UserId): string => `${companyUrl(site, company)}/users/${part(login)}`;
export const userGroupsUrl = (site: RestSite, user: UserId, offset: number, limit: number): string => `${userUrl(site, user)}/groups?${paged(offset, limit)}`;
export const userPermissionsUrl = (site: RestSite, user: UserId, limit: number): string => `${userUrl(site, user)}/accessPermissions?${paged(0, limit)}`;

export function usersUrl(site: RestSite, company: string, expand: readonly string[], offset: number, limit: number): string {
  const expansion = expand.length === 0 ? "" : `expand=${expand.join(",")}&`;
  return `${companyUrl(site, company)}/users?${expansion}fields=${[...USER_FIELDS, ...expand].join(",")}&${paged(offset, limit)}`;
}

/** A group whose company is known, so that it has an address. */
export type AddressedGroup = GroupId & { company: string };
const groupUrl = (site: RestSite, { company, variableName }: AddressedGroup): string => `${companyUrl(site, company)}/groups/${part(variableName)}`;
export const groupUsersUrl = (site: RestSite, group: AddressedGroup, offset: number, limit: number): string => `${groupUrl(site, group)}/users?${paged(offset, limit)}`;
export const groupSegmentsUrl = (site: RestSite, group: AddressedGroup): string => `${groupUrl(site, group)}/segments?uiMetadata=true`;

type Raw = Record<string, unknown>;

/** A name that something is known by, exactly as sent; null when there is none. */
const idOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const flagOf = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const nameOf = (value: unknown): string | null => (typeof value === "string" ? value : null);
const timeOf = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

/** Empty only when CPQ sent the field without a value. */
const textOf = (value: unknown): string | null => (value === null ? "" : nameOf(value));

/** `{value, displayValue}`, or a plain word as in Oracle's schema of a group. */
function codedOf(raw: unknown): CodedValue | null {
  const { value, displayValue } = isRecord(raw) ? raw : typeof raw === "number" ? { value: raw, displayValue: null } : { value: null, displayValue: raw };
  const code = typeof value === "number" || typeof value === "string" ? value : null;
  const label = nameOf(displayValue);
  return code === null && label === null ? null : { value: code, label };
}

/** Every row read, or null when one of them cannot be: a list with a gap is not a list. */
export function readRows<T>(items: unknown, read: (raw: unknown) => T | null): T[] | null {
  if (!Array.isArray(items)) return null;
  const rows = items.map(read);
  return rows.every((row) => row !== null) ? rows : null;
}

/** An expanded list inside a user. One that has more rows than were sent is not known. */
function expandedOf<T>(raw: unknown, read: (raw: unknown) => T | null): T[] | null {
  const rows = isRecord(raw) && raw.hasMore !== true ? readRows(raw.items, read) : null;
  return rows !== null && isRecord(raw) && typeof raw.totalResults === "number" && raw.totalResults > rows.length ? null : rows;
}

export function readGroupRef(raw: unknown): GroupRef | null {
  const variableName = isRecord(raw) ? idOf(raw.variableName) : null;
  return !isRecord(raw) || variableName === null ? null : { company: null, variableName, name: nameOf(raw.label) };
}

function readPermission(raw: unknown): AccessPermission | null {
  const variableName = isRecord(raw) ? idOf(raw.variableName) : null;
  return !isRecord(raw) || variableName === null ? null : { type: nameOf(raw.type), variableName, name: nameOf(raw.name), hasAccess: flagOf(raw.hasAccess) };
}

/** The access permissions of a user, or null when CPQ does not say that these are all of them. */
export function readWholePermissions(raw: unknown): AccessPermission[] | null {
  const permissions = expandedOf(raw, readPermission);
  return permissions !== null && isRecord(raw) && (raw.hasMore === false || raw.totalResults === permissions.length) ? permissions : null;
}

/** The login of a row in the users of a group. */
export const readLogin = (raw: unknown): string | null => (isRecord(raw) ? idOf(raw.login) : null);

function lastLoginOf(value: unknown): LastLogin {
  if (textOf(value) === "") return "never";
  const at = timeOf(value);
  return at === null ? null : { at };
}

/** One user of a company, from the list or from the answer for one user. Null when it has no login. */
export function readUser(raw: unknown, company: string): CpqUser | null {
  const login = readLogin(raw);
  if (!isRecord(raw) || login === null) return null;
  return {
    company,
    login,
    firstName: textOf(raw.firstName),
    // Oracle's sample writes "lastname", its schema "lastName".
    lastName: textOf(raw.lastName) ?? textOf(raw.lastname),
    email: textOf(raw.email),
    jobTitle: textOf(raw.jobTitle),
    externalSsoId: textOf(raw.externalSsoId),
    type: codedOf(raw.type),
    status: codedOf(raw.status),
    sso: codedOf(raw.enabledForSso),
    language: codedOf(raw.language),
    currency: codedOf(raw.currency),
    timeZone: codedOf(raw.timeZone),
    numberFormat: codedOf(raw.numberFormat),
    dateFormat: codedOf(raw.dateFormat),
    units: codedOf(raw.units),
    isUserAdmin: flagOf(raw.isUserAdminPermEnabled),
    isAccessAdmin: flagOf(raw.isAccessAdminPermEnabled),
    isApplicationAdmin: flagOf(raw.isApplicationAdminPermEnabled),
    isProxy: flagOf(raw.isProxyPermEnabled),
    isWebServicesOnly: flagOf(raw.isWebServicesOnly),
    dateAdded: timeOf(raw.dateAdded),
    dateModified: timeOf(raw.dateModified),
    lastLogin: lastLoginOf(raw.lastLogin),
    groups: expandedOf(raw.groups, readGroupRef),
    accessPermissions: expandedOf(raw.accessPermissions, readPermission),
  };
}

/** Everything about one user, or null when the answer is not a user. */
export const readUserDetails = (raw: unknown): UserDetails | null => (isRecord(raw) && readLogin(raw) !== null ? raw : null);

/** A list of groups writes the company as `{name, loginName}`, one group as `{value, displayValue}`. `hostLogin`: see `companiesOf`. */
export function readGroup(raw: unknown, hostLogin: string | null): CpqGroup | null {
  const variableName = isRecord(raw) ? idOf(raw.variableName) : null;
  if (!isRecord(raw) || variableName === null) return null;
  const company = isRecord(raw.company) ? (idOf(raw.company.loginName) ?? idOf(raw.company.value)) : null;
  return {
    company: company !== null && company === hostLogin ? HOST_COMPANY : company,
    variableName,
    name: nameOf(raw.label),
    type: codedOf(raw.type),
    status: codedOf(raw.status),
    isReadOnly: flagOf(raw.readOnly),
    access: null,
  };
}

/** The real login and the name of a company, before it is known whether it is the own site. */
export interface ListedCompany {
  login: string;
  name: string | null;
}

export function readCompany(raw: unknown): ListedCompany | null {
  const login = readLogin(raw);
  return !isRecord(raw) || login === null ? null : { login, name: nameOf(raw.name) };
}

/** The own site first, then the partner organizations. `host` is the answer for `_host`; null when CPQ gave none. */
export function companiesOf(listed: readonly ListedCompany[], host: ListedCompany | null): CpqCompany[] {
  const others = listed.filter(({ login }) => login !== HOST_COMPANY && login !== host?.login);
  return [{ login: HOST_COMPANY, name: host?.name ?? null, isHost: true }, ...others.map((company) => ({ ...company, isHost: host === null ? null : false }))];
}

const STATES: readonly SegmentState[] = ["off", "partly", "on"];

function stateOf({ status, checked }: Raw, below: readonly AccessSegment[]): SegmentState | null {
  if (typeof status === "number") return STATES[status] ?? null;
  if (typeof checked !== "boolean") return null;
  const state = checked ? "on" : "off";
  return below.every((segment) => segment.state === state) ? state : null;
}

function readSegment(raw: unknown): AccessSegment | null {
  const variableName = isRecord(raw) ? idOf(raw.variableName) : null;
  if (!isRecord(raw) || variableName === null) return null;
  const segments = isRecord(raw.segments) ? readSegments(raw.segments.items ?? []) : [];
  return segments === null ? null : { variableName, title: nameOf(raw.title), state: stateOf(raw, segments), segments };
}

export function readSegments(items: unknown): AccessSegment[] | null {
  return readRows(items, readSegment);
}

/** Null when CPQ did not send the number of the status. */
export function isActive({ status }: Pick<CpqUser, "status">): boolean | null {
  return status === null || status.value === null ? null : String(status.value) === "1";
}

export function hasSso({ sso }: Pick<CpqUser, "sso">): boolean | null {
  return sso?.value === "SSO_ENABLED" ? true : sso?.value === "NOT_ENABLED" ? false : null;
}
// ---------------------------------------------------------- end of what is assumed about CPQ --------------------------

export function groupedBy<T>(rows: readonly T[], keysOf: (row: T) => readonly string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    for (const key of keysOf(row)) {
      const same = groups.get(key);
      if (same === undefined) groups.set(key, [row]);
      else same.push(row);
    }
  }
  return groups;
}

/** Fills in the company of the groups of each user, where only one group has that variable name. */
export function linkGroups(users: readonly CpqUser[], groups: readonly CpqGroup[]): CpqUser[] {
  const byName = groupedBy(groups, ({ variableName }) => [variableName]);
  const link = (ref: GroupRef): GroupRef => {
    const same = byName.get(ref.variableName) ?? [];
    return ref.company === null && same.length === 1 ? { ...ref, company: same[0].company } : ref;
  };
  return users.map((user) => ({ ...user, groups: user.groups?.map(link) ?? null }));
}

/** The logins in one group, without a company. */
export interface GroupMembers {
  group: CpqGroup;
  logins: readonly string[];
}

/**
 * Fills in memberships that are not known, from the users of EVERY group of the site. A login that two people can have
 * stays not known: two of `users` have it, or users of a company that was not fetched can (`everyCompany` is false).
 */
export function withGroupMembers(users: readonly CpqUser[], members: readonly GroupMembers[], { everyCompany }: { everyCompany: boolean }): CpqUser[] {
  const people = groupedBy(users, ({ login }) => [login]);
  const groupsOf = new Map<string, GroupRef[]>();
  for (const { group, logins } of members) {
    const ref = { company: group.company, variableName: group.variableName, name: group.name };
    for (const login of new Set(logins)) groupsOf.set(login, [...(groupsOf.get(login) ?? []), ref]);
  }
  return users.map((user) => {
    if (user.groups !== null) return user;
    const found = groupsOf.get(user.login) ?? [];
    const isCertain = found.length === 0 || (everyCompany && people.get(user.login)?.length === 1);
    return isCertain ? { ...user, groups: found } : user;
  });
}

/** `Jones, John`, or the login of a user without a name. */
export function personName({ lastName, firstName, login }: Pick<CpqUser, "lastName" | "firstName" | "login">): string {
  const name = [lastName, firstName].filter((part) => part !== null && part.trim() !== "").join(", ");
  return name === "" ? login : name;
}

/** The part after the last `@`, in small letters; null when there is none. */
export function domainOf(address: string): string | null {
  const at = address.lastIndexOf("@");
  const domain = at < 0 ? "" : address.slice(at + 1).trim().toLowerCase();
  return domain === "" ? null : domain;
}

/** The different addresses in an email field, in small letters. Words without a domain are no address. */
export function addressesOf(email: string | null): string[] {
  const parts = (email ?? "").toLowerCase().split(/[\s,;|]+/);
  return [...new Set(parts.filter((address) => domainOf(address) !== null))];
}

export const hasSeveralEmails = ({ email }: Pick<CpqUser, "email">): boolean => addressesOf(email).length > 1;

/** Each address that more than one user has, with those users. */
export function sharedEmails(users: readonly CpqUser[]): Map<string, CpqUser[]> {
  return new Map([...groupedBy(users, ({ email }) => addressesOf(email))].filter(([, same]) => same.length > 1));
}

/** An address for a log line or a message: without the company, the group and the login, which are names. */
export function withoutNames(url: string): string {
  const [path, ...query] = url.split("?");
  const hidden = path.replace(/(\/rest\/v\d+\/companies\/)(.+)$/, (_all, start: string, names: string) => start + names.split("/").map((one, i) => (i % 2 === 0 ? "…" : one)).join("/"));
  return [hidden, ...query].join("?");
}

/** Which CPQ site an address belongs to, without the REST version or a page. */
export const siteIdOf = (url: string): string => new URL(url).origin;

/** False only when both fetches say that they asked another site: nothing of the one may then be compared with the other. */
export const isSameSite = (before: Pick<UsersAndGroups, "site"> | null, after: Pick<UsersAndGroups, "site">): boolean =>
  before?.site === undefined || after.site === undefined || before.site === after.site;

/** A fetch does not read the segments of the groups, so those that were read before stay, with their date. */
export function withKeptAccess(before: UsersAndGroups | null, after: UsersAndGroups): UsersAndGroups {
  if (before === null || !isSameSite(before, after)) return after;
  const read = new Map(before.groups.map((group) => [groupKey(group), group.access]));
  return { ...after, groups: after.groups.map((group) => ({ ...group, access: group.access ?? read.get(groupKey(group)) ?? null })) };
}

const isStoredUser = (raw: unknown): boolean => isRecord(raw) && typeof raw.login === "string" && typeof raw.company === "string" && (raw.groups === null || Array.isArray(raw.groups));
const isStoredGroup = (raw: unknown): boolean => isRecord(raw) && typeof raw.variableName === "string";
const isStoredCompany = (raw: unknown): boolean => isRecord(raw) && typeof raw.login === "string";

/** The stored data, or null when the file is damaged or from a newer version. */
export function parseUsersAndGroups(text: string): UsersAndGroups | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw) || raw.version !== 1 || timeOf(raw.fetchedAt) === null || typeof raw.fetchedBy !== "string") return null;
    if (raw.site !== undefined && typeof raw.site !== "string") return null;
    const isWhole = ([["companies", isStoredCompany], ["users", isStoredUser], ["groups", isStoredGroup]] as const).every(([list, check]) => {
      const rows = raw[list];
      return Array.isArray(rows) && rows.every(check);
    });
    return isWhole ? (raw as unknown as UsersAndGroups) : null;
  } catch {
    return null; // Not JSON. The caller reports a damaged file; the text of the error could quote a name.
  }
}
