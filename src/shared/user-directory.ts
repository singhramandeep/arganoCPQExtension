// The fetched users and groups, prepared once so that each search and each link is quick: a row for each, who is in a
// group, and who shares an email. The Users and Groups page and its links read this. It holds people: never log it. Pure.

import { addressesOf, domainOf, groupKey, hasSeveralEmails, HOST_COMPANY, isActive, personName, sharedEmails, userKey } from "./cpq-users.ts";
import type { CodedValue, CpqCompany, CpqGroup, CpqUser, UsersAndGroups } from "./cpq-users.ts";
import { sharedLogins } from "./cpq-user-writes.ts";
import { segmentPlaces } from "./group-access.ts";
import type { SegmentPlace } from "./group-access.ts";

/** What the page says for a value that CPQ did not send. It is never "empty" or "no". */
export const NOT_KNOWN = "Not known";
export const NO_VALID_EMAIL = "no valid email";

export interface UserRow {
  key: string;
  user: CpqUser;
  name: string;
  /** In words, or `NOT_KNOWN`. */
  type: string;
  status: string;
  timeZone: string;
  isActive: boolean | null;
  /** Of every address, or only `NO_VALID_EMAIL` or `NOT_KNOWN`. */
  domains: readonly string[];
  hasSeveralEmails: boolean;
  sharesEmail: boolean;
  /** A user of another company has this login too. */
  sharesLogin: boolean;
  /** By `groupKey`; null when the groups are not known. */
  groups: ReadonlySet<string> | null;
  /** In milliseconds. */
  lastLogin: number | "never" | null;
  /** Name, login and email in small letters. */
  searched: string;
}

export interface GroupRow {
  key: string;
  group: CpqGroup;
  name: string;
  type: string;
  status: string;
  /** By name. */
  members: readonly UserRow[];
  /** False when a user can be in it without being in `members`, because the groups of that user are not fully known. */
  isComplete: boolean;
  /** Every access segment of the group; null when its access was not loaded. */
  segments: readonly SegmentPlace[] | null;
  searched: string;
}

export interface UserDirectory {
  data: UsersAndGroups;
  users: readonly UserRow[];
  groups: readonly GroupRow[];
  userByKey: ReadonlyMap<string, UserRow>;
  groupByKey: ReadonlyMap<string, GroupRow>;
  /** Each address that several users have, in small letters. */
  shared: ReadonlyMap<string, readonly UserRow[]>;
}

export const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

export function codedWords(value: CodedValue | null): string {
  if (value === null) return NOT_KNOWN;
  return value.label || String(value.value ?? "") || "(empty)";
}

function domainsOf(email: string | null): string[] {
  if (email === null) return [NOT_KNOWN];
  const domains = addressesOf(email).flatMap((address) => domainOf(address) ?? []);
  return domains.length === 0 ? [NO_VALID_EMAIL] : [...new Set(domains)];
}

function userRow(user: CpqUser, sharing: ReadonlySet<string>, logins: ReadonlySet<string>): UserRow {
  const key = userKey(user);
  const { lastLogin, login, email, groups } = user;
  return {
    key,
    user,
    name: personName(user),
    type: codedWords(user.type),
    status: codedWords(user.status),
    timeZone: codedWords(user.timeZone),
    isActive: isActive(user),
    domains: domainsOf(email),
    hasSeveralEmails: hasSeveralEmails(user),
    sharesEmail: sharing.has(key),
    sharesLogin: logins.has(login.toLowerCase()),
    groups: groups === null ? null : new Set(groups.map(groupKey)),
    lastLogin: lastLogin === null || lastLogin === "never" ? lastLogin : Date.parse(lastLogin.at),
    searched: [personName(user), `${user.firstName ?? ""} ${user.lastName ?? ""}`, login, email ?? ""].join("\n").toLowerCase(),
  };
}

/** One row for each key: CPQ can send a row twice, when something was added while the pages were read. */
const rowsByKey = <T extends { key: string; name: string }>(rows: readonly T[]): Map<string, T> => new Map([...rows].sort((a, b) => byText(a.name, b.name)).map((row) => [row.key, row]));

function membersByGroup(users: Iterable<UserRow>): Map<string, UserRow[]> {
  const members = new Map<string, UserRow[]>();
  for (const row of users) {
    for (const key of row.groups ?? []) {
      const rows = members.get(key);
      if (rows === undefined) members.set(key, [row]);
      else rows.push(row);
    }
  }
  return members;
}

export function directoryOf(data: UsersAndGroups): UserDirectory {
  const sharedUsers = sharedEmails([...new Map(data.users.map((user) => [userKey(user), user])).values()]);
  const sharing = new Set([...sharedUsers.values()].flat().map(userKey));
  const logins = sharedLogins(data.users);
  const userByKey = rowsByKey(data.users.map((user) => userRow(user, sharing, logins)));
  const members = membersByGroup(userByKey.values());
  const isEveryListKnown = data.users.every(({ groups }) => groups !== null);
  // A group of a user whose company is not known can be each group with that variable name.
  const unclear = new Set(data.users.flatMap(({ groups }) => (groups ?? []).filter(({ company }) => company === null).map(({ variableName }) => variableName)));
  const groupRow = (group: CpqGroup): GroupRow => ({
    key: groupKey(group),
    group,
    name: group.name || group.variableName,
    type: codedWords(group.type),
    status: codedWords(group.status),
    members: members.get(groupKey(group)) ?? [],
    isComplete: isEveryListKnown && (group.company === null || !unclear.has(group.variableName)),
    segments: group.access === null ? null : segmentPlaces(group.access.segments),
    searched: `${group.name ?? ""}\n${group.variableName}`.toLowerCase(),
  });
  const groupByKey = rowsByKey(data.groups.map(groupRow));
  const shared = new Map([...sharedUsers].sort(([a], [b]) => byText(a, b)).map(([address, same]) => [address, same.flatMap((user) => userByKey.get(userKey(user)) ?? [])]));
  return { data, users: [...userByKey.values()], groups: [...groupByKey.values()], userByKey, groupByKey, shared };
}

interface WithCompanies {
  data: { companies: readonly CpqCompany[]; groups: readonly CpqGroup[] };
}

/** The name of a company for the user. */
export function companyTitle({ data }: WithCompanies, login: string | null): string {
  if (login === null) return NOT_KNOWN;
  return data.companies.find((company) => company.login === login)?.name || (login === HOST_COMPANY ? "Own site" : login);
}

/** A group can be of a company that was not fetched. */
export const hasSeveralCompanies = ({ data }: WithCompanies): boolean =>
  new Set([...data.companies.map(({ login }) => login), ...data.groups.flatMap(({ company }) => company ?? [])]).size > 1;

/** What a list says beside each user or group: its company, or nothing when the site has only one. */
export const companyLabels = (directory: WithCompanies): ((company: string | null) => string) => (hasSeveralCompanies(directory) ? (company) => companyTitle(directory, company) : () => "");
