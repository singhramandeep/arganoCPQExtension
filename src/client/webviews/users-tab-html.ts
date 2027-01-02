// The Users tab of the Users and Groups page: the list with its summary and filters, and the details of one user.

import { permissionTypeWords } from "../../shared/user-changes.ts";
import type { AccessPermission } from "../../shared/cpq-users.ts";
import { groupKey } from "../../shared/cpq-users.ts";
import { SHARED_LOGIN } from "../../shared/cpq-user-writes.ts";
import { detailRows, lastLoginWords, userSections } from "../../shared/user-details.ts";
import { companyLabels, companyTitle, hasSeveralCompanies, NOT_KNOWN } from "../../shared/user-directory.ts";
import type { UserDirectory, UserRow } from "../../shared/user-directory.ts";
import { ownLoginOf, lockOutText } from "../../shared/user-gate.ts";
import { ACTIVITY_BUTTONS, activityCount, ADMIN_CHOICES, INACTIVE_USERS, isActivityShown, LAST_LOGIN_CHOICES, SHOWN_LIMIT, sharedAmong, SSO_CHOICES, USE_CHOICES, USER_COLUMNS, userOptions, userSummary, visibleUsers, YES_NO } from "../../shared/user-search.ts";
import type { ActivityButton, Option, UserFilters } from "../../shared/user-search.ts";
import { escapeHtml, facts, part } from "./html.ts";
import { actButton, changeButton, choicesOf, contextOf, detailsHead, foundIn, groupLink, referencesHtml, selectField, soft, sortedTable, summaryHtml, companyHtml, tag, tickField, userLink, whyNotHtml, withCompany, words } from "./users-pieces-html.ts";
import type { FetchedState } from "./users-pieces-html.ts";

/** Last login has its choices in an order of its own: a list of numbers as keys comes first in JavaScript, and "never" after it. */
const LAST_LOGINS = choicesOf(LAST_LOGIN_CHOICES);

type ListFilter = readonly [name: keyof UserFilters, label: string, choices: readonly Option[]];
/** These stay in sight; the others are behind More filters until they are set. */
const FIRST_FILTERS = 4;
const TICKS = [["severalEmails", "Several emails"], ["sameEmail", "Same email"], ["noGroup", "No group"]] as const;

function listFilters(directory: UserDirectory): ListFilter[] {
  const options = userOptions(directory);
  return [
    ["type", "Type", options.type],
    ["status", "Status", options.status],
    ["domain", "Email domain", options.domain],
    ["timeZone", "Time zone", options.timeZone],
    ["group", "Group", options.group],
    ["access", "Can access", options.access],
    ["admin", "Administrator rights", choicesOf(ADMIN_CHOICES)],
    ["lastLogin", "Last login", LAST_LOGINS],
    ["use", "Use in BML", choicesOf(USE_CHOICES)],
    ["sso", "SSO", choicesOf(SSO_CHOICES)],
    ["webServices", "Web services only", choicesOf(YES_NO)],
    ...(hasSeveralCompanies(directory) ? [["company", "Company", options.company] as const] : []),
  ];
}

/** Every filter that is set, in words, because most of them can be behind More filters. */
function setFiltersWords(lists: readonly ListFilter[], filters: UserFilters): string {
  const chosen = lists.filter(([name]) => filters[name] !== "").map(([name, label, choices]) => `${label}: ${choices.find(({ value }) => value === filters[name])?.label ?? "No longer there"}`);
  const set = [...(filters.text.trim() === "" ? [] : [`Text: ${filters.text.trim()}`]), ...chosen, ...TICKS.filter(([name]) => filters[name]).map(([, label]) => label)];
  return set.length === 0 ? "No filter is set." : `Filters set: ${set.join("; ")}.`;
}

function filtersHtml(directory: UserDirectory, filters: UserFilters): string {
  const lists = listFilters(directory);
  const isInSight = ([name]: ListFilter): boolean => lists.findIndex(([other]) => other === name) < FIRST_FILTERS || filters[name] !== "";
  const fieldsOf = (some: readonly ListFilter[]): string => some.map(([name, label, choices]) => selectField("users", name, label, choices, String(filters[name]))).join("");
  const ticksOf = (isSet: boolean): string => TICKS.filter(([name]) => filters[name] === isSet).map(([name, label]) => tickField("users", name, label, isSet)).join("");
  const rest = lists.filter((list) => !isInSight(list));
  const more = `<details class="fold" data-open="users-more"><summary>More filters</summary><div class="fields tight">${fieldsOf(rest)}</div><div class="bar">${ticksOf(false)}</div></details>`;
  return `${fieldsOf(lists.filter(isInSight))}<div class="bar whole">${more}${ticksOf(true)}${actButton("summary", "Clear Filters", { list: "users", filters: "{}" })}${soft(setFiltersWords(lists, filters))}</div>`;
}

/** The buttons about activity above the table. One that is on can be selected again to take its filters away. */
function activityHtml(state: FetchedState): string {
  const buttons = (Object.keys(ACTIVITY_BUTTONS) as ActivityButton[]).map((name) =>
    `<button type="button" data-act="activity" data-list="users" data-name="${name}" aria-pressed="${isActivityShown(state.users, name)}">${ACTIVITY_BUTTONS[name].label} <strong>${activityCount(state.directory, name, contextOf(state)).toLocaleString("en-US")}</strong></button>`);
  const isLately = isActivityShown(state.users, "notLately");
  return `<div class="bar">${buttons.join("")}</div>${isLately ? `<p class="soft">Users who can log in and did not for more than 90 days, or never did. Users whose last login or status is not known are left out.</p>` : ""}`;
}

/** Only in the list of inactive users. */
const activateCell = (state: FetchedState, { key, name }: UserRow): string => `<td>${changeButton(state, "activateUser", "Activate User...", { key }, { name })}</td>`;

function rowHtml(row: UserRow, company: string, more = ""): string {
  const { user, hasSeveralEmails, groups } = row;
  const email = user.email === null ? soft(NOT_KNOWN) : `${escapeHtml(user.email)}${hasSeveralEmails ? ` ${tag("Several emails")}` : ""}`;
  const cells = [userLink(row), withCompany(user.login, company), email, words(row.type), words(row.status), groups === null ? soft(NOT_KNOWN) : String(groups.size), words(lastLoginWords(user)), words(row.timeZone)];
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}${more}</tr>`;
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
  const isOfInactive = users.filters.status === INACTIVE_USERS.status;
  const companyOf = companyLabels(directory);
  const table = sortedTable("users", {
    columns: USER_COLUMNS, sort: users.sort, rows, total: directory.users.length,
    rowHtml: (row) => rowHtml(row, companyOf(row.user.company), isOfInactive ? activateCell(state, row) : ""),
    ...(isOfInactive ? { lastColumn: "Change" } : {}),
  });
  return `${isOfInactive && rows.length > 0 ? whyNotHtml(state) : ""}${table}${users.filters.sameEmail ? sameEmailHtml(directory, rows) : ""}`;
}

function groupsHtml(state: FetchedState, { user, key, sharesLogin }: UserRow): string {
  const { groupByKey } = state.directory;
  const companyOf = companyLabels(state.directory);
  if (user.groups === null) return `<p>${soft(`${NOT_KNOWN}. CPQ did not send the groups of this user.`)}</p>`;
  if (user.groups.length === 0) return "<p>No group.</p>";
  const items = user.groups.map((group) => {
    const known = groupByKey.get(groupKey(group));
    // A group that is not in the last fetch has no address on CPQ.
    const remove = known === undefined ? "" : changeButton(state, "removeGroup", "Remove", { key, group: known.key }, { name: known.name, isOff: sharesLogin });
    return `<li><span>${known === undefined ? escapeHtml(group.name || group.variableName) : groupLink(known)} ${soft(group.variableName)}${companyHtml(companyOf(group.company))}</span>${remove}</li>`;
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

/** What can be done with this user, and a line for each thing that cannot. */
function changesOf(state: FetchedState, { user, key, isActive }: UserRow): { buttons: string; notes: string } {
  const own = ownLoginOf(state.signIn, user, null);
  const button = (act: string, label: string, whyNot: string | null = null): string => changeButton(state, act, label, { key }, { isOff: whyNot !== null });
  const [noPassword, noInactivate] = [lockOutText("resetPassword", own), lockOutText("inactivate", own)];
  // Without a status it is not known which of the two would be right.
  const status = isActive === null ? "" : isActive ? button("inactivateUser", "Inactivate User...", noInactivate) : button("activateUser", "Activate User...");
  const buttons = [button("editUser", "Edit User..."), button("createSimilarUser", "Create Similar User..."), button("resetUserPassword", "Reset Password...", noPassword), status];
  const whyNot = state.whyNotChange !== null ? [] : [noPassword, isActive === true ? noInactivate : null, isActive === null ? "CPQ did not send the status of this user, so the user cannot be inactivated or activated here." : null];
  return { buttons: buttons.join(""), notes: `${whyNotHtml(state)}${whyNot.flatMap((text) => (text === null ? [] : [`<p>${soft(text)}</p>`])).join("")}` };
}

function detailsHtml(state: FetchedState, key: string): string {
  const { directory } = state;
  const row = directory.userByKey.get(key);
  if (row === undefined) return `${detailsHead("User")}<p>This user is not in the last fetch.</p>`;
  const sections = userSections(row.user, companyTitle(directory, row.user.company)).map(({ title, rows }) => part(title, facts(rows.map(([name, value]) => [name, words(value)]))));
  const { buttons, notes } = changesOf(state, row);
  return [
    detailsHead(row.name, buttons),
    notes,
    ...(row.hasSeveralEmails ? [`<p>${tag("Several emails")}</p>`] : []),
    ...sections,
    part("Groups", `${row.sharesLogin ? `<p>${soft(SHARED_LOGIN)}</p>` : ""}${groupsHtml(state, row)}`, row.user.groups === null ? "" : changeButton(state, "addGroup", "Add Group...", { key }, { isOff: row.sharesLogin })),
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
  return { "users-details": "", "users-summary": summaryHtml("users", userSummary(directory, contextOf(state))), "users-filters": filtersHtml(directory, users.filters), "users-activity": activityHtml(state), "users-table": tableHtml(state) };
}
