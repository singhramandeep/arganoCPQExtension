// What the tabs of the Users and Groups page share: links to users and groups, numbers that set a filter, filter fields,
// sorted tables, and where BML names something. Every value of CPQ is escaped here or in the tab.

import { relative } from "node:path";
import { counted } from "../../shared/counted.ts";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import type { Environment, EnvironmentPlace } from "../../shared/environments.ts";
import type { DatedChange } from "../../shared/change-history.ts";
import type { UserDetails } from "../../shared/cpq-users.ts";
import { COUNT_SERVER_SCRIPTS_SETTING } from "../../shared/server-scripts.ts";
import type { UserChanges } from "../../shared/user-changes.ts";
import { NOT_KNOWN } from "../../shared/user-directory.ts";
import type { GroupRow, UserDirectory, UserRow } from "../../shared/user-directory.ts";
import { SHOWN_LIMIT, SUMMARY_LIMIT, useOf } from "../../shared/user-search.ts";
import type { GroupView, Option, SearchContext, Sort, SummaryRow, UserView } from "../../shared/user-search.ts";
import type { ScriptReference } from "../../shared/user-references.ts";
import type { GroupAccessState } from "../group-access.ts";
import type { FoundUserReferences } from "../user-references.ts";
import type { ReferencesState } from "../user-reference-searches.ts";
import { escapeHtml, note, part } from "./html.ts";
import type { UserNotice } from "./user-notice-html.ts";

export const USERS_TABS = ["users", "groups", "changes"] as const;
export type UsersTab = (typeof USERS_TABS)[number];
export type ListName = "users" | "groups";

/** Everything that the page shows; the command owns it. */
export interface UsersPageState {
  place: EnvironmentPlace;
  /** The folder of the environment; a path below it is shown without it. */
  folder: string | null;
  /** Null when nothing is fetched. */
  directory: UserDirectory | null;
  references: ReferencesState | null;
  now: number;
  tab: UsersTab;
  users: UserView;
  groups: GroupView;
  /** The user and the group whose details are open in their tab, by key. */
  openUser: string | null;
  openGroup: string | null;
  /** What is typed above the users of the open group. */
  memberText: string;
  /** Which groups are read now, and which could not be. */
  access: GroupAccessState;
  /** What Show All Details read, by `userKey`. It is never stored. */
  details: ReadonlyMap<string, UserDetails>;
  /** Newest first. */
  changes: readonly DatedChange<UserChanges>[];
  /** The date of the chosen summary; null for the newest. */
  changesAt: string | null;
  changesShown: number;
  /** Why the users cannot be changed now, or null. */
  whyNotChange: string | null;
  /** How the extension signs in, to find its own login among the users. */
  signIn: Pick<Environment, "platform" | "username" | "oauthClientId">;
  /** How the last change of a user or a group ended. */
  notice: UserNotice | null;
}

/** A page that has data. */
export type FetchedState = UsersPageState & { directory: UserDirectory };

export const foundIn = ({ references }: Pick<UsersPageState, "references">): FoundUserReferences | null => (references?.status === "found" ? references.found : null);
/** The summary that the tab Changes shows: the chosen one, or the newest. */
export const chosenChanges = ({ changes, changesAt }: Pick<UsersPageState, "changes" | "changesAt">): DatedChange<UserChanges> | undefined => changes.find(({ date }) => date === changesAt) ?? changes[0];
export const contextOf = (state: Pick<UsersPageState, "references" | "now">): SearchContext => ({ references: foundIn(state), now: state.now });

export function actButton(act: string, label: string, data: Readonly<Record<string, string>> = {}, more = ""): string {
  return `<button type="button" data-act="${act}"${dataOf(data)}${more === "" ? "" : ` ${more}`}>${escapeHtml(label)}</button>`;
}

const dataOf = (data: Readonly<Record<string, string>>): string => Object.entries(data).map(([name, value]) => ` data-${name}="${escapeHtml(value)}"`).join("");
const link = (act: string, label: string, data: Readonly<Record<string, string>>, title = ""): string =>
  `<a href="#" data-act="${act}"${dataOf(data)}${title === "" ? "" : ` title="${escapeHtml(title)}"`}>${escapeHtml(label)}</a>`;

export const userLink = ({ key, name }: Pick<UserRow, "key" | "name">): string => link("openUser", name, { key });
export const groupLink = ({ key, name }: Pick<GroupRow, "key" | "name">): string => link("openGroup", name, { key });
export const soft = (text: string): string => `<span class="soft">${escapeHtml(text)}</span>`;
export const tag = (text: string): string => `<span class="tag">${escapeHtml(text)}</span>`;
/** A value in words, where "not known" looks different from a value. */
export const words = (text: string): string => (text === NOT_KNOWN ? soft(text) : escapeHtml(text));

/** A company from `companyLabels`, after a login or a variable name. */
export const companyHtml = (company: string): string => (company === "" ? "" : ` ${soft(company)}`);
export const withCompany = (name: string, company: string): string => `${escapeHtml(name)}${companyHtml(company)}`;

/** Numbers that set a filter. A long row is cut, and Show all opens the rest. */
export function summaryHtml<F extends object>(list: ListName, rows: readonly SummaryRow<F>[]): string {
  return `<dl class="numbers">${rows.map(({ title, numbers }) => {
    const buttons = numbers.map(({ label, count, filters }) => `<button type="button" data-act="summary" data-list="${list}" data-filters="${escapeHtml(JSON.stringify(filters))}">${escapeHtml(label)} <strong>${count === null ? "…" : count.toLocaleString("en-US")}</strong></button>`);
    const rest = buttons.slice(SUMMARY_LIMIT);
    const more = rest.length === 0 ? "" : `<details class="more" data-open="${list}-${escapeHtml(title)}"><summary>Show all ${numbers.length}</summary><div class="bar">${rest.join("")}</div></details>`;
    return `<div><dt>${escapeHtml(title)}</dt><dd><div class="bar">${buttons.slice(0, SUMMARY_LIMIT).join("")}</div>${more}</dd></div>`;
  }).join("")}</dl>`;
}

/** A filter with a list. A chosen value that the data does not have any more stays in it; otherwise the list would say All above a filtered table. */
export function selectField(list: ListName, name: string, label: string, options: readonly Option[], chosen: string): string {
  const all = chosen === "" || options.some(({ value }) => value === chosen) ? options : [...options, { value: chosen, label: "No longer there" }];
  const choices = all.map(({ value, label: text }) => `<option value="${escapeHtml(value)}"${value === chosen ? " selected" : ""}>${escapeHtml(text)}</option>`).join("");
  return `<div class="field"><label for="${list}-${name}">${escapeHtml(label)}</label><select id="${list}-${name}" data-list="${list}" data-filter="${name}"><option value="">All</option>${choices}</select></div>`;
}

export const choicesOf = (choices: Readonly<Record<string, string>>): Option[] => Object.entries(choices).map(([value, label]) => ({ value, label }));

export const tickField = (list: ListName, name: string, label: string, isOn: boolean): string =>
  `<label class="choice"><input type="checkbox" data-list="${list}" data-filter="${name}"${isOn ? " checked" : ""}> ${escapeHtml(label)}</label>`;

/** Saves everything that the filters leave, or the chosen summary. */
export const exportButton = (list: UsersTab): string => actButton("export", "Export...", { list });

/** A table whose columns sort, with "42 of 173" above it. `rows` are all that the filters leave. `lastColumn` is one that does not sort. */
export function sortedTable<Column extends string, Row>(list: ListName, { columns, sort, rows, total, rowHtml, lastColumn }: { columns: Readonly<Record<Column, string>>; sort: Sort<Column>; rows: readonly Row[]; total: number; rowHtml: (row: Row) => string; lastColumn?: string }): string {
  const count = `<p role="status"><strong>${rows.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}</strong>${rows.length > SHOWN_LIMIT ? `. The first ${SHOWN_LIMIT} are shown. Use the filters to see others.` : ""}</p>`;
  if (rows.length === 0) return `${count}<p>Nothing matches these filters.</p>`;
  const head = (Object.entries(columns) as [Column, string][]).map(([column, label]) => {
    const isSorted = sort.column === column;
    return `<th aria-sort="${isSorted ? (sort.isDown ? "descending" : "ascending") : "none"}"><button type="button" class="sort" data-act="sort" data-list="${list}" data-column="${column}">${escapeHtml(label)}${isSorted ? (sort.isDown ? " &#9660;" : " &#9650;") : ""}</button></th>`;
  });
  return `<div class="head">${count}${exportButton(list)}</div><div class="scroll"><table><thead><tr>${head.join("")}${lastColumn === undefined ? "" : `<th>${escapeHtml(lastColumn)}</th>`}</tr></thead><tbody>${rows.slice(0, SHOWN_LIMIT).map(rowHtml).join("")}</tbody></table></div>`;
}

/** Why a reference can be missing: what was not searched. */
function searchedNote({ downloaded, serverScripts }: FoundUserReferences): string {
  const code = setupStepTitle("downloadEnvironment");
  const all = setupStepTitle("getAllCode");
  const missing = [
    ...(downloaded === 0 ? [`No downloaded script was searched. Run <strong>${code}</strong> first.`] : []),
    ...(serverScripts === "off" ? [`Rules and actions of All Code were left out, because the setting <code>${COUNT_SERVER_SCRIPTS_SETTING}</code> is off.`] : []),
    ...(serverScripts === "noAllCode" ? [`Rules and actions were not searched, because All Code is not on this computer. Run <strong>${all}</strong> to search them too.`] : []),
  ];
  return missing.length === 0 ? "" : note(missing.map((text) => `<p>${text}</p>`).join(""), "warning");
}

/** Above the lists: whether the numbers about BML can be trusted. */
export function searchStateHtml({ references }: Pick<UsersPageState, "references">): string {
  if (references === null) return "";
  if (references.status === "searching") return `<p class="soft" role="status">Searching the scripts for users and groups...</p>`;
  if (references.status === "failed") return note(`<p><strong>The scripts could not be searched.</strong> It is not known what BML uses. See <strong>Output > Oracle CPQ BML Workbench</strong>.</p>${actButton("searchScripts", "Search Again")}`, "error");
  return searchedNote(references.found);
}

export function useWords(references: ReadonlyMap<string, readonly ScriptReference[]> | undefined, key: string): string {
  const use = useOf(references, key);
  if (use === null) return soft(NOT_KNOWN);
  return use === "none" ? soft("No reference found") : `${use === "used" ? "Used" : "Possible"} (${counted(references?.get(key)?.length ?? 0, "line")})`;
}

/** Inside the environment; a path that is not below it stays whole. */
function shownPath(path: string, folder: string | null): string {
  const inside = folder === null ? path : relative(folder, path);
  return (inside === "" || inside.startsWith("..") ? path : inside).replaceAll("\\", "/");
}

const referenceRow = ({ path, line, level, sameNameInOtherCompany }: ScriptReference, folder: string | null): string =>
  `<li><span>${link("openScript", `${shownPath(path, folder)}:${line}`, { path, line: String(line) }, path)}</span><span>${tag(level === "used" ? "Used" : "Possible")}${sameNameInOtherCompany ? ` ${soft("same name in another company")}` : ""}</span></li>`;

/** "References in BML" of a user or a group. It never says "not used", because a name can be built while a script runs. */
export function referencesHtml(state: Pick<UsersPageState, "references" | "folder">, references: readonly ScriptReference[] = []): string {
  const isKnown = foundIn(state) !== null;
  const list = references.length === 0 ? `<p>No reference found. A name that a script builds while it runs cannot be found.</p>` : `<ul class="rows">${references.slice(0, SHOWN_LIMIT).map((reference) => referenceRow(reference, state.folder)).join("")}</ul>${references.length > SHOWN_LIMIT ? `<p class="soft">The first ${SHOWN_LIMIT} of ${references.length.toLocaleString("en-US")}.</p>` : ""}`;
  return part("References in BML", `${searchStateHtml(state)}${isKnown ? list : ""}`);
}

/** A button that changes a user or opens the page for it. When that is not possible it is off, and `whyNotHtml` says why. */
export const changeButton = ({ whyNotChange }: Pick<UsersPageState, "whyNotChange">, act: string, label: string, data: Readonly<Record<string, string>>, { name = "", isOff = false } = {}): string =>
  actButton(act, label, data, [...(name === "" ? [] : [`aria-label="${escapeHtml(`${label} ${name}`)}"`]), ...(whyNotChange !== null || isOff ? ["disabled"] : [])].join(" "));
export const whyNotHtml = ({ whyNotChange }: Pick<UsersPageState, "whyNotChange">): string => (whyNotChange === null ? "" : `<p>${soft(whyNotChange)}</p>`);

/** The first line of the details of a user or group. */
export const detailsHead = (name: string, more = ""): string => `<div class="head"><h2>${escapeHtml(name)}</h2><div class="bar">${more}${actButton("back", "Back to List")}</div></div>`;
