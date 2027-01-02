// What the exported files of the Users and Groups page hold: the columns and the words of each. The files hold personal data:
// the caller writes them only where the user chooses, and never logs a cell. Pure.

import { safeFileName } from "./cpq-tasks.ts";
import { groupKey } from "./cpq-users.ts";
import type { AccessPermission } from "./cpq-users.ts";
import { toCsv, toWorkbookCsv } from "./csv.ts";
import { formatTimestamp } from "./script-status.ts";
import { OTHER_LOGIN_WARNING, permissionTypeWords, STATE_WORDS } from "./user-changes.ts";
import type { ChangedItem, UserChanges } from "./user-changes.ts";
import { groupProperties, sizeWords, userSections } from "./user-details.ts";
import type { DetailRow } from "./user-details.ts";
import { companyTitle, NOT_KNOWN } from "./user-directory.ts";
import type { GroupRow, UserDirectory, UserRow } from "./user-directory.ts";
import type { UserReferences } from "./user-references.ts";
import { USE_CHOICES, useOf } from "./user-search.ts";
import { csvToXlsx } from "./xlsx-writer.ts";

/** The first row has the titles. */
export type ExportTable = readonly (readonly string[])[];
export type ExportFormat = "xlsx" | "csv";

const EMPTY = "(empty)";
/** Not a comma or semicolon: a spreadsheet can take these for the next cell, and a name after one could then run as a formula. */
const BETWEEN = " | ";

const listWords = (items: readonly string[] | null): string => (items === null ? NOT_KNOWN : items.length === 0 ? EMPTY : items.join(BETWEEN));
const yesNo = (value: boolean | null): string => (value === null ? NOT_KNOWN : value ? "Yes" : "No");

function tableOf<Row>(rows: readonly Row[], cellsOf: (row: Row) => readonly DetailRow[]): ExportTable {
  // A title that comes twice keeps its first place.
  const cells = rows.map((row) => new Map(cellsOf(row)));
  return cells.length === 0 ? [] : [[...cells[0].keys()], ...cells.map((row) => [...row.values()])];
}

function groupNames({ groupByKey }: UserDirectory, { user }: UserRow): string {
  return listWords(user.groups?.map((group) => {
    const name = groupByKey.get(groupKey(group))?.name ?? (group.name || group.variableName);
    return name === group.variableName ? name : `${name} (${group.variableName})`;
  }) ?? null);
}

const permissionWords = ({ type, name, variableName, hasAccess }: AccessPermission): string =>
  `${name || variableName}${type === null ? "" : ` (${permissionTypeWords(type)})`}: ${yesNo(hasAccess)}`;

/** Every stored property of these users. */
export function usersTable(directory: UserDirectory, rows: readonly UserRow[]): ExportTable {
  return tableOf(rows, (row) => [
    ["Name", row.name],
    ["Login", row.user.login],
    ...userSections(row.user, companyTitle(directory, row.user.company)).flatMap((section) => section.rows),
    ["Groups", groupNames(directory, row)],
    ["Access permissions", listWords(row.user.accessPermissions?.map(permissionWords) ?? null)],
  ]);
}

/** What is off is left out, and a state that is not known is not. */
const accessWords = ({ segments }: GroupRow): string =>
  listWords(segments?.filter(({ state }) => state !== "off").map(({ label, state }) => `${label}: ${state === null ? NOT_KNOWN : STATE_WORDS[state]}`) ?? null);

/** `references` is null while it is not known what BML uses. */
export function groupsTable(directory: UserDirectory, rows: readonly GroupRow[], references: UserReferences | null): ExportTable {
  return tableOf(rows, (row) => {
    const use = useOf(references?.groups, row.key);
    const { access, company } = row.group;
    return [
      ...groupProperties(row, companyTitle(directory, company)),
      ["Users", sizeWords(row)],
      ["Used in BML", use === null ? NOT_KNOWN : USE_CHOICES[use]],
      ["Access read on", access === null ? NOT_KNOWN : formatTimestamp(access.readAt)],
      ["Access that is on or partly on", accessWords(row)],
    ];
  });
}

const itemWords = (item: ChangedItem | null): string => (item === null ? "" : `${item.name}${item.isRemoved ? " (removed)" : ""}`);

/** One summary of changes, as its tab shows it. A change without a user, a group or values has empty cells there. */
export function changesTable(directory: UserDirectory, { from, to, isOtherLogin, changes }: UserChanges): ExportTable {
  const [head, ...rows] = tableOf(changes, ({ what, user, group, before, after }) => [
    ["Change", what],
    ["User", itemWords(user)],
    ["Login", user?.id ?? ""],
    ["Group", itemWords(group)],
    ["Group variable name", group?.id ?? ""],
    ["Company", companyTitle(directory, (user ?? group)?.company ?? null)],
    ["Before", before ?? ""],
    ["After", after ?? ""],
    ["Compared from", formatTimestamp(from)],
    ["Compared to", formatTimestamp(to)],
  ]);
  if (head === undefined) return [];
  return isOtherLogin ? [head, head.map((_title, at) => (at === 0 ? `Warning: ${OTHER_LOGIN_WARNING}` : "")), ...rows] : [head, ...rows];
}

/** Excel says that a file with a longer text in a cell is damaged. One is kept for the apostrophe of `asTextCell`. */
const MAX_EXCEL_TEXT = 32_767 - 1;
const CUT = "... (cut here: the CSV file has all of it)";
const fitsExcel = (text: string): string => (text.length <= MAX_EXCEL_TEXT ? text : `${text.slice(0, MAX_EXCEL_TEXT - CUT.length)}${CUT}`);

export function exportBytes(table: ExportTable, format: ExportFormat, sheetName: string): Uint8Array {
  return format === "csv" ? new TextEncoder().encode(toCsv(table)) : csvToXlsx(toWorkbookCsv(table.map((row) => row.map(fitsExcel))), sheetName);
}

/** `place` as the user knows it, and the date of the data: of the fetch, or of the summary. */
export const exportFileName = (place: string, what: string, date: string, format: ExportFormat): string =>
  safeFileName(`${place.replaceAll(" / ", " - ").replace(/[\\/]/g, "-")} ${what} ${formatTimestamp(date).replace(":", "-")}.${format}`);
