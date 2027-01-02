// The Users and Groups page of an environment: the frame with its tabs, and the script that puts the parts in it. The command
// owns the state and sends the parts of the shown tab, so that what the user types and the scroll position stay.

import { setupStepTitle, USERS_STEP } from "../../shared/environment-setup.ts";
import { HELP } from "../../shared/guides.ts";
import { formatTimestamp } from "../../shared/script-status.ts";
import { companyTitle } from "../../shared/user-directory.ts";
import type { UserDirectory } from "../../shared/user-directory.ts";
import { changesParts } from "./changes-tab-html.ts";
import { groupsParts } from "./groups-tab-html.ts";
import { escapeHtml, note, page, part } from "./html.ts";
import { noticeHtml } from "./user-notice-html.ts";
import { actButton, searchStateHtml, USERS_TABS } from "./users-pieces-html.ts";
import type { FetchedState, UsersPageState, UsersTab } from "./users-pieces-html.ts";
import { usersParts } from "./users-tab-html.ts";

const COMPANIES_NAMED = 3;
const TAB_TITLES: Readonly<Record<UsersTab, string>> = { users: "Users", groups: "Groups", changes: "Changes" };
const TAB_PARTS: Readonly<Record<UsersTab, (state: FetchedState) => Record<string, string>>> = { users: usersParts, groups: groupsParts, changes: changesParts };

/** What the page script gets each time. */
export interface UsersPageDraw {
  type: "draw";
  tab: UsersTab;
  /** What is shown in the tab. Each has its own scroll position. */
  view: string;
  hasData: boolean;
  /** Whether a list is shown, and not the details of one of its rows. */
  lists: Record<"users" | "groups", boolean>;
  parts: Record<string, string>;
}

function bandHtml({ directory }: Pick<UsersPageState, "directory">): string {
  if (directory === null) return actButton("fetch", "Get Users and Groups");
  const { companies, fetchedAt } = directory.data;
  const names = companies.slice(0, COMPANIES_NAMED).map(({ login }) => companyTitle(directory, login));
  const rest = companies.length - names.length;
  return `<span>Fetched ${escapeHtml(formatTimestamp(fetchedAt))} · ${escapeHtml(names.join(", "))}${rest > 0 ? ` and ${rest} more` : ""}</span>${actButton("fetch", "Fetch Again")}`;
}

function notFetchedHtml({ place }: UsersPageState): string {
  const when = place.type === "prod" ? " since VS Code started. Users of production stay in memory only, unless you choose to keep them on this computer" : "";
  return note(`<p><strong>Not fetched</strong>${when}.</p><p>${escapeHtml(setupStepTitle(USERS_STEP))} gets the users, the groups and who is in them.</p>`);
}

/** The other tabs are drawn when the user goes there. */
export function usersPageDraw(state: UsersPageState): UsersPageDraw {
  const { directory, tab, openUser, openGroup } = state;
  const count = (rows: UserDirectory["users"] | UserDirectory["groups"] | undefined): string => (rows === undefined ? "" : ` (${rows.length.toLocaleString("en-US")})`);
  const open = { users: openUser, groups: openGroup, changes: null }[tab];
  const frame = {
    fetched: bandHtml(state),
    status: directory === null ? notFetchedHtml(state) : open === null && tab !== "changes" ? searchStateHtml(state) : "",
    notice: noticeHtml(state.notice),
    "count-users": count(directory?.users),
    "count-groups": count(directory?.groups),
  };
  return {
    type: "draw",
    tab,
    view: `${tab} ${open ?? ""}`,
    hasData: directory !== null,
    lists: { users: openUser === null, groups: openGroup === null },
    parts: { ...frame, ...(directory === null ? {} : TAB_PARTS[tab]({ ...state, directory })) },
  };
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const field = (id) => document.getElementById(id);
const all = (selector, from = document) => Array.from(from.querySelectorAll(selector));
const tabs = all('[role="tab"]');
let typing;
const sendFilters = (list) => {
  clearTimeout(typing);
  const filters = {};
  for (const input of all('[data-filter][data-list="' + list + '"]')) filters[input.dataset.filter] = input.type === 'checkbox' ? input.checked : input.value;
  vscode.postMessage({ type: 'filter', list, filters });
};
const later = (send) => { clearTimeout(typing); typing = setTimeout(send, 250); };
document.addEventListener('input', ({ target }) => {
  const { list, filter, members } = target.dataset;
  if (filter === 'text') later(() => sendFilters(list));
  if (members) later(() => vscode.postMessage({ type: 'members', key: members, text: target.value }));
});
document.addEventListener('change', ({ target }) => {
  const { list, filter, changes } = target.dataset;
  if (filter && filter !== 'text') sendFilters(list);
  if (changes) vscode.postMessage({ type: 'chooseChanges', date: target.value });
});
const showTab = (name) => {
  for (const tab of tabs) {
    const isShown = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(isShown));
    tab.tabIndex = isShown ? 0 : -1;
    field(tab.getAttribute('aria-controls')).hidden = !isShown;
  }
};
const chooseTab = (tab) => { showTab(tab.dataset.tab); tab.focus(); vscode.postMessage({ type: 'tab', tab: tab.dataset.tab }); };
document.querySelector('.tabs').addEventListener('keydown', (event) => {
  const at = tabs.indexOf(event.target);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (at < 0 || to === undefined) return;
  event.preventDefault();
  chooseTab(tabs[(to + tabs.length) % tabs.length]);
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-act], [data-tab]');
  if (!target) return;
  event.preventDefault();
  if (target.dataset.tab) return chooseTab(target);
  const { act, filters, line, ...data } = target.dataset;
  // A text that was typed a moment ago is sent first, so that it is not lost.
  if (act === 'export' && data.list !== 'changes') sendFilters(data.list);
  if (act === 'summary' || act === 'activity') {
    clearTimeout(typing);
    field(data.list + '-text').value = '';
  }
  vscode.postMessage({ ...data, type: act, filters: filters === undefined ? undefined : JSON.parse(filters), line: line === undefined ? undefined : Number(line) });
});
const shown = {};
const same = (a, b) => JSON.stringify({ ...a.dataset }) === JSON.stringify({ ...b.dataset });
// What has the keyboard, what is open and what is typed stays when a part is drawn again.
const fill = (id, html) => {
  if (shown[id] === html) return;
  shown[id] = html;
  const node = field(id);
  const active = node.contains(document.activeElement) ? document.activeElement : null;
  const were = all('details', node);
  const typed = all('input[type="text"]', node);
  node.innerHTML = html;
  for (const details of all('details', node)) details.open = were.find((old) => same(old, details))?.open ?? details.open;
  for (const input of all('input[type="text"]', node)) input.value = typed.find((old) => same(old, input))?.value ?? '';
  if (active) all(active.tagName, node).find((other) => same(active, other))?.focus();
};
let view = null;
const scrolled = {};
window.addEventListener('message', ({ data }) => {
  if (data.type === 'setText') field(data.list + '-text').value = data.text;
  if (data.type !== 'draw') return;
  const isOther = view !== data.view;
  if (isOther && view !== null) scrolled[view] = window.scrollY;
  // A hidden element, and the body, have no offsetParent.
  const isLost = () => document.activeElement?.offsetParent == null;
  const hadFocus = !isLost();
  for (const id of ['content', 'remove', 'panels']) field(id).hidden = !data.hasData;
  showTab(data.tab);
  for (const list of ['users', 'groups']) field(list + '-list').hidden = !data.lists[list];
  const hadNotice = shown.notice;
  for (const [id, html] of Object.entries(data.parts)) fill(id, html);
  // The answer of CPQ is at the top, and the button can be far below it.
  if (data.parts.notice && data.parts.notice !== hadNotice) window.scrollTo(0, 0);
  if (!isOther) return;
  view = data.view;
  // A list is where the user left it; details start at the top.
  const isDetails = data.lists[data.tab] === false;
  window.scrollTo(0, isDetails ? 0 : (scrolled[view] ?? 0));
  if (hadFocus && isLost()) (isDetails ? all('[data-act="back"]').find((b) => b.offsetParent !== null) : tabs.find((tab) => tab.dataset.tab === data.tab))?.focus({ preventScroll: true });
});
vscode.postMessage({ type: 'ready' });
`;

const listHtml = (list: "users" | "groups", label: string, text: string, more = ""): string =>
  `<div id="${list}-list"><div id="${list}-summary"></div><div class="part close"><div class="fields tight"><div class="field"><label for="${list}-text">${label}</label><input type="text" id="${list}-text" data-list="${list}" data-filter="text" value="${escapeHtml(text)}"></div><div id="${list}-filters" class="within"></div></div>${more}<div id="${list}-table"></div></div></div>`;

const REMOVE = part(
  "Remove",
  `<p>Deletes the users, the groups and the changes from this computer, without the Recycle Bin. Nothing changes on CPQ.</p><button type="button" class="danger" data-act="deleteData">Delete Users and Groups Data...</button><p class="soft more">This data is about people. When it is stored in the workspace, AI assistants other than Claude Code can still open its files.</p>`,
);

export interface UsersPageFrame {
  state: UsersPageState;
  nonce: string;
  cspSource: string;
}

/** The frame; the parts are sent after the page says that it is ready. */
export function usersAndGroupsHtml({ state: { place, tab, users, groups }, nonce, cspSource }: UsersPageFrame): string {
  const tabButton = (name: UsersTab): string =>
    `<button type="button" role="tab" id="tab-${name}" data-tab="${name}" aria-controls="panel-${name}" aria-selected="${name === tab}" tabindex="${name === tab ? 0 : -1}">${TAB_TITLES[name]}<span id="count-${name}"></span></button>`;
  const content: Readonly<Record<UsersTab, string>> = {
    users: `${listHtml("users", "Name, login or email", users.filters.text, `<div id="users-activity" class="between"></div>`)}<div id="users-details"></div>`,
    groups: `${listHtml("groups", "Name or variable name", groups.filters.text, `<div id="groups-load" class="between"></div>`)}<div id="groups-details"></div><div id="groups-segments"></div><div id="groups-members-head"></div><div id="groups-members"></div><div id="groups-more"></div>`,
    changes: `<div id="changes-list"></div>`,
  };
  const panels = USERS_TABS.map((name) => `<div role="tabpanel" id="panel-${name}" aria-labelledby="tab-${name}"${name === tab ? "" : " hidden"}>${content[name]}</div>`).join("");
  return page({
    band: { title: "Users and Groups", place, controls: `<div id="fetched" class="bar"></div>` },
    help: HELP.usersAndGroups,
    body: `<div id="content" hidden><div class="tabs top" role="tablist" aria-label="Users, groups and changes">${USERS_TABS.map(tabButton).join("")}</div></div><div id="notice" role="status"></div><div id="status"></div><div id="panels" hidden>${panels}</div><div id="remove" hidden>${REMOVE}</div>`,
    script: SCRIPT,
    nonce,
    cspSource,
    wide: true,
  });
}
