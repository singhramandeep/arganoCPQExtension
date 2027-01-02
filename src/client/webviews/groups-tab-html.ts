// The Groups tab of the Users and Groups page: the list with its summary and filters, and the details of one group.

import { SHARED_LOGIN } from "../../shared/cpq-user-writes.ts";
import { groupProperties, sizeWords } from "../../shared/user-details.ts";
import { companyLabels, companyTitle, hasSeveralCompanies } from "../../shared/user-directory.ts";
import type { GroupRow, UserDirectory } from "../../shared/user-directory.ts";
import { GROUP_COLUMNS, groupFilterOptions, groupSummary, NEW_USER_VIEW, SHOWN_LIMIT, SIZE_CHOICES, USE_CHOICES, visibleGroups, visibleUsers } from "../../shared/user-search.ts";
import type { GroupFilters } from "../../shared/user-search.ts";
import { accessPartHtml, loadAccessHtml } from "./group-access-html.ts";
import { escapeHtml, facts, note, part } from "./html.ts";
import { actButton, changeButton, choicesOf, companyHtml, contextOf, detailsHead, foundIn, groupLink, referencesHtml, selectField, soft, sortedTable, summaryHtml, userLink, useWords, whyNotHtml, withCompany, words } from "./users-pieces-html.ts";
import type { FetchedState } from "./users-pieces-html.ts";

/** Above this the users of a group have a search field. */
const MEMBERS_WITHOUT_SEARCH = 20;

function filtersHtml(directory: UserDirectory, filters: GroupFilters): string {
  const options = groupFilterOptions(directory);
  const field = (name: keyof GroupFilters, label: string, choices: Parameters<typeof selectField>[3]): string => selectField("groups", name, label, choices, filters[name]);
  const fields = [
    field("type", "Type", options.type),
    field("status", "Status", options.status),
    field("size", "Number of users", choicesOf(SIZE_CHOICES)),
    field("segment", "Access segment", options.segment),
    field("use", "Use in BML", choicesOf(USE_CHOICES)),
    ...(hasSeveralCompanies(directory) ? [field("company", "Company", options.company)] : []),
  ];
  return `<div class="fields">${fields.join("")}</div><p>${actButton("summary", "Clear Filters", { list: "groups", filters: "{}" })}</p>`;
}

function tableHtml(state: FetchedState): string {
  const { directory, groups } = state;
  const rows = visibleGroups(directory, groups, contextOf(state));
  const references = foundIn(state)?.groups;
  const companyOf = companyLabels(directory);
  const rowHtml = (row: GroupRow): string => {
    const cells = [groupLink(row), withCompany(row.group.variableName, companyOf(row.group.company)), words(row.type), words(row.status), sizeWords(row), useWords(references, row.key)];
    return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  };
  return sortedTable("groups", { columns: GROUP_COLUMNS, sort: groups.sort, rows, total: directory.groups.length, rowHtml });
}

function propertiesHtml(directory: UserDirectory, row: GroupRow): string {
  return part("Group", facts(groupProperties(row, companyTitle(directory, row.group.company)).map(([title, value]) => [title, words(value)])));
}

/** The heading and the search field. The list is a part of its own, so that typing does not draw the field again. */
function membersHeadHtml(state: FetchedState, row: GroupRow): string {
  const isReadOnly = row.group.isReadOnly === true;
  const incomplete = row.isComplete ? "" : note("<strong>Not complete.</strong> CPQ did not say of every user which groups it has, so more users can be in this group.", "warning");
  const search = row.members.length > MEMBERS_WITHOUT_SEARCH ? `<div class="field"><label for="members-text">Search these users</label><input type="text" id="members-text" data-members="${escapeHtml(row.key)}"></div>` : "";
  const why = state.whyNotChange === null && isReadOnly ? `<p>${soft("This group is read-only on CPQ, so no user can be added to it.")}</p>` : whyNotHtml(state);
  return part(`Users (${sizeWords(row)})`, `${why}${incomplete}${search}`, changeButton(state, "addUser", "Add User...", { key: row.key }, { isOff: isReadOnly }));
}

function membersHtml(state: FetchedState, { key, members }: GroupRow): string {
  const { memberText } = state;
  const companyOf = companyLabels(state.directory);
  if (members.length === 0) return "<p>No user.</p>";
  const rows = visibleUsers({ users: members }, { ...NEW_USER_VIEW, filters: { ...NEW_USER_VIEW.filters, text: memberText } }, { references: null, now: 0 });
  const list = rows.slice(0, SHOWN_LIMIT).map((row) => `<li><span>${userLink(row)} ${soft(row.user.login)}${companyHtml(companyOf(row.user.company))}${row.sharesLogin ? ` ${soft("Same login in another company")}` : ""}</span><span class="bar">${words(row.status)} ${changeButton(state, "removeUser", "Remove", { key, user: row.key }, { name: row.name, isOff: row.sharesLogin })}</span></li>`);
  const count = rows.length < members.length || rows.length > SHOWN_LIMIT ? `<p role="status">${rows.length.toLocaleString("en-US")} of ${members.length.toLocaleString("en-US")}${rows.length > SHOWN_LIMIT ? `. The first ${SHOWN_LIMIT} are shown.` : ""}</p>` : "";
  const why = rows.slice(0, SHOWN_LIMIT).some(({ sharesLogin }) => sharesLogin) ? `<p>${soft(SHARED_LOGIN)}</p>` : "";
  return `${why}${count}<ul class="rows">${list.join("")}</ul>`;
}

/** The details of a group, empty while the list is shown. */
const NO_DETAILS = { "groups-details": "", "groups-segments": "", "groups-members-head": "", "groups-members": "", "groups-more": "" };

function detailParts(state: FetchedState, key: string): Record<string, string> {
  const row = state.directory.groupByKey.get(key);
  if (row === undefined) return { ...NO_DETAILS, "groups-details": `${detailsHead("Group")}<p>This group is not in the last fetch.</p>` };
  return {
    "groups-details": `${detailsHead(row.name)}${propertiesHtml(state.directory, row)}`,
    "groups-segments": accessPartHtml(state, row),
    "groups-members-head": membersHeadHtml(state, row),
    "groups-members": membersHtml(state, row),
    "groups-more": referencesHtml(state, foundIn(state)?.groups.get(key)),
  };
}

/** The parts of the tab, by the ID of their element. */
export function groupsParts(state: FetchedState): Record<string, string> {
  const { directory, groups, openGroup } = state;
  if (openGroup !== null) return detailParts(state, openGroup);
  return {
    ...NO_DETAILS,
    "groups-summary": summaryHtml("groups", groupSummary(directory, contextOf(state))),
    "groups-filters": filtersHtml(directory, groups.filters),
    "groups-load": loadAccessHtml(state),
    "groups-table": tableHtml(state),
  };
}
