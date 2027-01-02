// What the details of a user show: the stored properties in sections, and everything that CPQ sends for Show All Details.
// It is about people: never log it. Pure.

import type { CpqUser, UserDetails } from "./cpq-users.ts";
import { formatTimestamp } from "./script-status.ts";
import { userPropertyTitle, userPropertyWords } from "./user-changes.ts";
import type { UserProperty } from "./user-changes.ts";
import { codedWords, NOT_KNOWN } from "./user-directory.ts";
import type { GroupRow } from "./user-directory.ts";

const EMPTY = "(empty)";

/** Title and value, both plain text. */
export type DetailRow = readonly [title: string, value: string];
export interface DetailSection {
  title: string;
  rows: DetailRow[];
}

const SECTIONS: readonly (readonly [title: string, properties: readonly UserProperty[]])[] = [
  ["Person", ["firstName", "lastName", "email", "jobTitle"]],
  ["Account", ["type", "dateAdded"]],
  ["Administrator rights", ["isUserAdmin", "isAccessAdmin", "isApplicationAdmin", "isProxy"]],
  ["Signing in", ["sso", "externalSsoId", "isWebServicesOnly"]],
  ["Language and formats", ["language", "currency", "timeZone", "numberFormat", "dateFormat", "units"]],
];

export const lastLoginWords = ({ lastLogin }: Pick<CpqUser, "lastLogin">): string => (lastLogin === null ? NOT_KNOWN : lastLogin === "never" ? "Never" : formatTimestamp(lastLogin.at));

/** `company` in words. Groups and access permissions are not here, because they have links or lists of their own. */
export function userSections(user: CpqUser, company: string): DetailSection[] {
  const more: Readonly<Record<string, DetailRow[]>> = {
    Person: [["Login", user.login], ["Company", company]],
    Account: [["Status", codedWords(user.status)], ["Date modified", user.dateModified === null ? NOT_KNOWN : formatTimestamp(user.dateModified)], ["Last login", lastLoginWords(user)]],
  };
  return SECTIONS.map(([title, properties]) => ({
    title,
    rows: [...properties.map((property): DetailRow => [userPropertyTitle(property), userPropertyWords(user, property) ?? NOT_KNOWN]), ...(more[title] ?? [])],
  }));
}

/** The properties of a group. Its users and its access are not here, because they have parts of their own. */
export function groupProperties({ group, type, status }: GroupRow, company: string): DetailRow[] {
  const readOnly = group.isReadOnly === null ? NOT_KNOWN : group.isReadOnly ? "Yes" : "No";
  return [["Name", (group.name ?? NOT_KNOWN) || EMPTY], ["Variable name", group.variableName], ["Company", company], ["Type", type], ["Status", status], ["Read-only", readOnly]];
}

/** The number of users, with "at least" when CPQ did not say of every user which groups it has. */
export const sizeWords = ({ members, isComplete }: Pick<GroupRow, "members" | "isComplete">): string => (isComplete ? "" : "at least ") + members.length.toLocaleString("en-US");

type Raw = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

function listRows(title: string, items: readonly unknown[], hasMore: boolean): DetailRow[] {
  const rows = items.flatMap((item, at) => valueRows(`${title} ${at + 1}`, item));
  return [...(rows.length === 0 ? [[title, EMPTY] as const] : rows), ...(hasMore ? [[title, "CPQ has more of these than it sent."] as const] : [])];
}

function valueRows(title: string, value: unknown): DetailRow[] {
  if (value === null || value === undefined || value === "") return [[title, EMPTY]];
  if (Array.isArray(value)) return listRows(title, value, false);
  if (!isRecord(value)) return [[title, String(value)]];
  if (Array.isArray(value.items)) return listRows(title, value.items, value.hasMore === true);
  if ("displayValue" in value) return [[title, `${String(value.displayValue ?? EMPTY)} (${String(value.value ?? EMPTY)})`]];
  return detailRows(value, title);
}

/** Every property by CPQ's own name. Only `links` is left out: these are addresses for programs and say nothing about the user. */
export function detailRows(details: UserDetails, above = ""): DetailRow[] {
  return Object.entries(details).filter(([name]) => name !== "links").flatMap(([name, value]) => valueRows(above === "" ? name : `${above} > ${name}`, value));
}
