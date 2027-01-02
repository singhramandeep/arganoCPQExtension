// The Users tab of the Users and Groups page: the list with its summary and filters, and the details of one user.

import { permissionTypeWords } from "../../shared/user-changes.ts";
import type { AccessPermission } from "../../shared/cpq-users.ts";
import { groupKey } from "../../shared/cpq-users.ts";
import { detailRows, lastLoginWords, userSections } from "../../shared/user-details.ts";
import { companyTitle, hasSeveralCompanies, NOT_KNOWN } from "../../shared/user-directory.ts";
import type { UserDirectory, UserRow } from "../../shared/user-directory.ts";
import { ADMIN_CHOICES, LAST_LOGIN_CHOICES, SHOWN_LIMIT, sharedAmong, SSO_CHOICES, USE_CHOICES, USER_COLUMNS, userOptions, userSummary, visibleUsers, YES_NO } from "../../shared/user-search.ts";
import type { UserFilters } from "../../shared/user-search.ts";
import { escapeHtml, facts, part } from "./html.ts";
import { actButton, changeButton, choicesOf, contextOf, detailsHead, foundIn, groupLink, referencesHtml, selectField, soft, sortedTable, summaryHtml, tag, tickField, userLink, whyNotHtml, words } from "./users-pieces-html.ts";
import type { FetchedState } from "./users-pieces-html.ts";

/** Last login has its choices in an order of its own: a list of numbers as keys comes first in JavaScript, and "never" after it. */
const LAST_LOGINS = choicesOf(LAST_LOGIN_CHOICES);

function filtersHtml(directory: UserDirectory, filters: UserFilters): string {
  const options = userOptions(directory);
  const field = (name: keyof UserFilters, label: string, choices: Parameters<typeof selectField>[3]): string => selectField("users", name, label, choices, String(filters[name]));
  const first = [field("type", "Type", options.type), field("status", "Status", options.status), field("domain", "Email domain", options.domain), field("timeZone", "Time zone", options.timeZone)];
  const more = [
    field("group", "Group", options.group),
    field("access", "Can access", options.access),
    field("admin", "Administrator rights", choicesOf(ADMIN_CHOICES)),
    field("lastLogin", "Last login", LAST_LOGINS),
    field("use", "Use in BML", choicesOf(USE_CHOICES)),
    field("sso", "SSO", choicesOf(SSO_CHOICES)),
    field("webServices", "Web services only", choicesOf(YES_NO)),
    ...(hasSeveralCompanies(directory) ? [field("company", "Company", options.company)] : []),
  ];
  const ticks = [tickField("users", "severalEmails", "Several emails", filters.severalEmails), tickField("users", "sameEmail", "Same email", filters.sameEmail), tickField("users", "noGroup", "No group", filters.noGroup)];
  return `<div class="fields">${first.join("")}</div><details class="fold" data-open="users-more"><summary>More filters</summary><div class="fields">${more.join("")}</div><div class="bar">${ticks.join("")}</div></details><p>${actButton("summary", "Clear Filters", { list: "users", filters: "{}" })}</p>`;
}

function rowHtml(row: UserRow): string {
  const { user, hasSeveralEmails, groups } = row;
  const email = user.email === null ? soft(NOT_KNOWN) : `${escapeHtml(user.email)}${hasSeveralEmails ? ` ${tag("Several emails")}` : ""}`;
  const cells = [userLink(row), escapeHtml(user.login), email, words(row.type), words(row.status), groups === null ? soft(NOT_KNOWN) : String(groups.size), words(lastLoginWords(user)), words(row.timeZone)];
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
}

/** With the filter Same email: who shares which address. */
function sameEmailHtml(directory: UserDirectory, rows: readonly UserRow[]): string {
  const shared = sharedAmong(directory, rows);
  if (shared.length === 0) return "";
  const list = shared.slice(0, SHOWN_LIMIT).map(([address, users]) => `<li><strong>${escapeHtml(address)}</strong><span>${users.map(userLink).join(", ")}</span></li>`);
  return part("Same email", `<ul class="rows">${list.join("")}</ul>${shared.length > SHOWN_LIMIT ? `<p class="soft">The first ${SHOWN_LIMIT} of ${shared.length.toLocaleString("en-US")} addresses.</p>` : ""}`);
}

function tableHtml(state: FetchedState): string {
  const { directory, users } = state;
  const rows = visibleUsers(directory, users, contextOf(state));
  const table = sortedTable("users", { columns: USER_COLUMNS, sort: users.sort, rows, total: directory.users.length, rowHtml });
  return `${table}${users.filters.sameEmail ? sameEmailHtml(directory, rows) : ""}`;
}

function groupsHtml(state: FetchedState, { user, key }: UserRow): string {
  const { groupByKey } = state.directory;
  if (user.groups === null) return `<p>${soft(`${NOT_KNOWN}. CPQ did not send the groups of this user.`)}</p>`;
  if (user.groups.length === 0) return "<p>No group.</p>";
  const items = user.groups.map((group) => {
    const known = groupByKey.get(groupKey(group));
    // A group that is not in the last fetch has no address on CPQ.
    const remove = known === undefined ? "" : changeButton(state, "removeGroup", "Remove", { key, group: known.key }, { name: known.name });
    return `<li><span>${known === undefined ? escapeHtml(group.name || group.variableName) : groupLink(known)} ${soft(group.variableName)}</span>${remove}</li>`;
  });
  return `<ul class="rows">${items.join("")}</ul>`;
}

function accessHtml(permissions: readonly AccessPermission[] | null): string {
  if (permissions === null) return `<p>${soft(`${NOT_KNOWN}. CPQ did not send the access permissions of this user.`)}</p>`;
  if (permissions.length === 0) return "<p>CPQ sent no access permissions.</p>";
  const types = [...new Set(permissions.map(({ type }) => type))];
  return facts(types.map((type) => {
    const title = type === null ? NOT_KNOWN : permissionTypeWords(type);
    const list = permissions.filter((permission) => permission.type === type);
    return [title.charAt(0).toUpperCase() + title.slice(1), list.map(({ name, variableName, hasAccess }) => `${escapeHtml(name || variableName)}: ${hasAccess === null ? soft(NOT_KNOWN) : hasAccess ? "Yes" : "No"}`).join("<br>")];
  }));
}

function sharingHtml({ shared }: UserDirectory, { key }: UserRow): string {
  const others = [...shared].filter(([, users]) => users.some((user) => user.key === key)).map(([address, users]) => `<li>${escapeHtml(address)}: ${users.filter((user) => user.key !== key).map(userLink).join(", ")}</li>`);
  return others.length === 0 ? "" : part("Other users with the same email", `<ul>${others.join("")}</ul>`);
}

/** Everything that CPQ sent for this user, until the page closes. */
function allDetailsHtml({ details }: FetchedState, key: string): string {
  const all = details.get(key);
  const button = actButton("showAllDetails", all === undefined ? "Show All Details" : "Read Again", { key });
  const text = all === undefined ? "<p>Reads everything that CPQ has about this user. It is not stored, and is gone when this page closes.</p>" : facts(detailRows(all).map(([title, value]) => [title, escapeHtml(value)]));
  return part("All details", text, button);
}

function detailsHtml(state: FetchedState, key: string): string {
  const { directory } = state;
  const row = directory.userByKey.get(key);
  if (row === undefined) return `${detailsHead("User")}<p>This user is not in the last fetch.</p>`;
  const sections = userSections(row.user, companyTitle(directory, row.user.company)).map(({ title, rows }) => part(title, facts(rows.map(([name, value]) => [name, words(value)]))));
  return [
    detailsHead(row.name, `${changeButton(state, "editUser", "Edit User...", { key })}${changeButton(state, "createSimilarUser", "Create Similar User...", { key })}`),
    whyNotHtml(state),
    ...(row.hasSeveralEmails ? [`<p>${tag("Several emails")}</p>`] : []),
    ...sections,
    part("Groups", groupsHtml(state, row), row.user.groups === null ? "" : changeButton(state, "addGroup", "Add Group...", { key })),
    part("Access permissions", accessHtml(row.user.accessPermissions)),
    sharingHtml(directory, row),
    referencesHtml(state, foundIn(state)?.users.get(key)),
    allDetailsHtml(state, key),
  ].join("");
}

/** The parts of the tab, by the ID of their element. */
export function usersParts(state: FetchedState): Record<string, string> {
  const { directory, users, openUser } = state;
  if (openUser !== null) return { "users-details": detailsHtml(state, openUser) };
  return { "users-details": "", "users-summary": summaryHtml("users", userSummary(directory, contextOf(state))), "users-filters": filtersHtml(directory, users.filters), "users-table": tableHtml(state) };
}
