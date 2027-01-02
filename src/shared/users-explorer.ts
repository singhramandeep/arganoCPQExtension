// What the CPQ Explorer shows of the CPQ users and user groups: the words of their rows, the types, and which rows a long
// list has. It holds people: never log it. Names are typed by someone else, so every text here is plain and in one line. Pure.

import { groupedBy } from "./cpq-users.ts";
import { counted } from "./counted.ts";
import { byText, companyLabels, NOT_KNOWN } from "./user-directory.ts";
import type { GroupRow, UserDirectory, UserRow } from "./user-directory.ts";
import type { ReferenceLevel } from "./user-references.ts";
import { SHOWN_LIMIT, USE_CHOICES } from "./user-search.ts";

/** How an inactive CPQ user looks; the legend explains it. */
export const INACTIVE_USER_LOOK = { color: "disabledForeground", word: "Inactive", meaning: "This CPQ user cannot log in" } as const;

/** What is known about the use of a group in BML: a level, nothing found, or why it is not known. */
export type GroupUse = ReferenceLevel | "none" | "notSearched" | "searching" | "failed";

const USE_WORDS: Readonly<Record<GroupUse, string>> = {
  ...USE_CHOICES,
  notSearched: "not searched yet. Open the page to search the scripts",
  searching: "the scripts are being searched",
  failed: "the scripts could not be searched",
};

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const linesOf = (lines: readonly (string | null)[]): string => lines.filter((line) => line !== null).map(oneLine).join("\n");

export interface RowText {
  label: string;
  description: string;
  tooltip: string;
}

const described = (...words: readonly string[]): string => words.filter((word) => word !== "").map(oneLine).join(" · ");
const companyLine = (company: string): string | null => (company === "" ? null : `Company: ${company}`);

/** Active or not in our words, with the word of CPQ when that is another one. */
function statusWords({ isActive, status }: UserRow): string {
  if (isActive === null) return status;
  const word = isActive ? "Active" : INACTIVE_USER_LOOK.word;
  return status.toLowerCase() === word.toLowerCase() || status === NOT_KNOWN ? word : `${word} (${status})`;
}

export function userRowText(row: UserRow, directory: UserDirectory): RowText {
  const { name, user, groups } = row;
  const company = companyLabels(directory)(user.company);
  return {
    label: oneLine(name),
    description: described(name === user.login ? "" : user.login, company),
    tooltip: linesOf([name, `Login: ${user.login}`, companyLine(company), `Type: ${row.type}`, `Status: ${statusWords(row)}`, `Groups: ${groups === null ? NOT_KNOWN : groups.size}`]),
  };
}

export function groupRowText(row: GroupRow, directory: UserDirectory, use: GroupUse): RowText {
  const { name, group, members, isComplete } = row;
  const users = `${isComplete ? "" : "at least "}${counted(members.length, "user")}`;
  const mark = use === "used" || use === "possible" ? USE_WORDS[use] : "";
  const company = companyLabels(directory)(group.company);
  return {
    label: oneLine(name),
    description: described(users, mark, company),
    tooltip: linesOf([name, `Variable name: ${group.variableName}`, companyLine(company), `Type: ${row.type}`, `Status: ${row.status}`, `Users: ${users}`, `BML: ${USE_WORDS[use]}`]),
  };
}

export interface UserType {
  /** As the filter of the page knows it. */
  type: string;
  label: string;
  users: readonly UserRow[];
}

/** By name; users without a known type come last. */
export function userTypes({ users }: Pick<UserDirectory, "users">): UserType[] {
  return [...groupedBy(users, ({ type }) => [type])]
    .sort(([a], [b]) => Number(a === NOT_KNOWN) - Number(b === NOT_KNOWN) || byText(a, b))
    .map(([type, same]) => ({ type, label: `${oneLine(type)} (${same.length.toLocaleString("en-US")})`, users: same }));
}

/** The first `SHOWN_LIMIT` rows and those that a link asked for, in the order of the list; `more` is how many are left out. */
export function shownRows<Row extends { key: string }>(rows: readonly Row[], asked: ReadonlySet<string>): { shown: Row[]; more: number } {
  const shown = rows.filter(({ key }, at) => at < SHOWN_LIMIT || asked.has(key));
  return { shown, more: rows.length - shown.length };
}
