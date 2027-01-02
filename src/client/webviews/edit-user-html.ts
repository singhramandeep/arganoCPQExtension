// The page that edits a CPQ user. Its fields are drawn only when their values come from elsewhere, so that typing is never
// disturbed; the rest is drawn after each change. Every value of CPQ is escaped here or in user-form-html.ts.

import { isActive, personName } from "../../shared/cpq-users.ts";
import type { CpqGroup, CpqUser } from "../../shared/cpq-users.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { NOT_KNOWN } from "../../shared/user-directory.ts";
import { editProblems, editWarnings, questionRows } from "../../shared/user-edit.ts";
import { lockOutText } from "../../shared/user-gate.ts";
import type { EditSession } from "../user-edit-session.ts";
import { bullets, escapeHtml, facts, note, page, part, table } from "./html.ts";
import { choiceFieldsHtml, groupListHtml, groupMatchesHtml, permissionFieldsHtml, personFieldsHtml, rightFieldsHtml, signInFieldsHtml } from "./user-form-html.ts";
import { noticeHtml } from "./user-notice-html.ts";
import { actButton } from "./users-pieces-html.ts";

/** Everything that the page shows; the command owns it. */
export interface EditUserState {
  session: EditSession;
  /** The groups and the users of the last fetch. */
  groups: readonly CpqGroup[];
  users: readonly CpqUser[];
  company: string;
  groupText: string;
  isBusy: boolean;
  /** Why nothing can be saved now, whatever is typed. */
  whyNot: string | null;
}

/** What the page script gets each time. */
export interface EditUserDraw {
  type: "draw";
  version: number;
  isBusy: boolean;
  parts: Record<string, string>;
  /** The fields; the page takes them only with another version. */
  form: Record<string, string>;
}

const cells = (values: readonly string[]): string => values.map((value) => `<td>${escapeHtml(value)}</td>`).join("");

function saveHtml({ session: { before, draft }, groups, whyNot, isBusy }: EditUserState, changes: number): string {
  const problems = editProblems(before.values, draft, groups);
  const why = isBusy ? "Saving..." : (whyNot ?? (changes === 0 ? "Nothing is changed yet." : problems.length > 0 ? problems.join(" ") : null));
  return `<button type="button" class="primary" data-act="save"${why === null ? "" : " disabled"}>Save to CPQ...</button><span role="status">${escapeHtml(why ?? counted(changes, "change"))}</span>`;
}

/** What the user still has to decide after an answer of CPQ. */
function decideHtml({ drift, unsent }: EditSession): string {
  if (unsent !== null) return note(`<p>The fields show what CPQ has now. Not everything that you typed is there.</p>${actButton("putBack", "Put My Changes Back")}`, "warning");
  if (drift.length === 0) return "";
  const rows = drift.map(({ title, before, now, wanted }, index) =>
    `<tr>${cells([title, before, now, wanted])}<td>${actButton("useCpq", "Use CPQ's", { index: String(index) }, `aria-label="${escapeHtml(`Use CPQ's value: ${title}`)}"`)}</td></tr>`);
  return part("Changed on CPQ meanwhile", `<p>Everything that you typed is still here. Save again to send your value, or take the value of CPQ.</p>${table(["Field", "When you opened it", "On CPQ now", "Yours", "Decide"], rows)}`);
}

function changesHtml({ session: { before, draft }, users }: EditUserState, rows: ReturnType<typeof questionRows>): string {
  if (rows.length === 0) return "<p>Nothing is changed yet.</p>";
  const warnings = editWarnings(before, draft, users);
  const list = table(["What", "From", "To"], rows.map(({ title, before: from, after }) => `<tr>${cells([title, from, after])}</tr>`));
  return `${list}${warnings.length === 0 ? "" : note(bullets(warnings), "warning")}`;
}

function whoHtml({ session: { before: { user } }, company }: EditUserState): string {
  const status = isActive(user);
  const rows = [["Login", user.login], ["Company", company], ["Status", status === null ? NOT_KNOWN : status ? "Active" : "Inactive"]] as const;
  return part(personName(user), facts(rows.map(([title, value]) => [title, escapeHtml(value)])));
}

const formHtml = ({ before, draft, choices, permissions }: EditSession): Record<string, string> => ({
  person: personFieldsHtml(draft),
  formats: choiceFieldsHtml(draft, choices),
  "sign-in": signInFieldsHtml(draft, before.values),
  access: permissionFieldsHtml(permissions, draft),
  rights: rightFieldsHtml(draft, before.values, lockOutText("removeUserAdmin", before.own)),
});

export function editUserDraw(state: EditUserState): EditUserDraw {
  const { session, groups, groupText, isBusy } = state;
  const { before, draft, notice, version } = session;
  const rows = questionRows(before.values, draft);
  const parts = {
    save: saveHtml(state, rows.length),
    notice: noticeHtml(notice),
    decide: decideHtml(session),
    who: whoHtml(state),
    "group-list": groupListHtml(draft, before.values, groups),
    "group-found": groupMatchesHtml(draft, groups, groupText),
    changes: changesHtml(state, rows),
  };
  return { type: "draw", version, isBusy, parts, form: formHtml(session) };
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const field = (id) => document.getElementById(id);
const all = (selector, from = document) => Array.from(from.querySelectorAll(selector));
let version = null;
let isBusy = false;
const valueOf = (input) => (input.type === 'checkbox' ? input.checked : input.value);
const sendTyped = () => {
  const fields = {};
  const permissions = {};
  for (const input of all('[data-field]:enabled')) fields[input.dataset.field] = valueOf(input);
  for (const input of all('[data-permission]:enabled')) permissions[input.dataset.permission] = valueOf(input);
  vscode.postMessage({ type: 'typed', version, fields, permissions });
};
const setBusy = (on) => {
  isBusy = on;
  field('form').inert = on;
  for (const button of all('[data-act="save"]')) button.disabled = button.disabled || on;
};
document.addEventListener('input', ({ target }) => {
  if (target.id === 'group-text') vscode.postMessage({ type: 'groupText', text: target.value });
  else if (target.dataset.field || target.dataset.permission) sendTyped();
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-act]');
  if (!target || isBusy) return;
  const { act, key, index } = target.dataset;
  // At once: a second click can come before the answer.
  if (act === 'save') setBusy(true);
  vscode.postMessage({ type: act, key, index: index === undefined ? undefined : Number(index) });
});
const shown = {};
const same = (a, b) => JSON.stringify({ ...a.dataset }) === JSON.stringify({ ...b.dataset });
const fill = (id, html, isForced) => {
  if (!isForced && shown[id] === html) return false;
  shown[id] = html;
  const node = field(id);
  const active = node.contains(document.activeElement) ? document.activeElement : null;
  node.innerHTML = html;
  // After Add Group or Remove the button is gone; the search field is the next best place for the keyboard.
  if (active) (all(active.tagName, node).find((other) => same(active, other)) ?? (id.startsWith('group-') ? field('group-text') : null))?.focus({ preventScroll: true });
  return true;
};
window.addEventListener('message', ({ data }) => {
  if (data.type !== 'draw') return;
  const isOther = version !== data.version;
  version = data.version;
  if (isOther) for (const [id, html] of Object.entries(data.form)) fill(id, html, true);
  const changed = Object.entries(data.parts).filter(([id, html]) => fill(id, html)).map(([id]) => id);
  setBusy(data.isBusy);
  // The answer of CPQ is at the top.
  if (changed.includes('notice') && data.parts.notice !== '') window.scrollTo(0, 0);
});
vscode.postMessage({ type: 'ready' });
`;

const holder = (id: string): string => `<div id="${id}"></div>`;

export interface EditUserFrame {
  place: EnvironmentPlace;
  groupText: string;
  nonce: string;
  cspSource: string;
}

/** The frame; the parts are sent after the page says that it is ready. */
export function editUserHtml({ place, groupText, nonce, cspSource }: EditUserFrame): string {
  const search = `<div class="field"><label for="group-text">Add Group: search by name or variable name</label><input type="text" id="group-text" value="${escapeHtml(groupText)}"></div>`;
  const sections = [
    part("Person", holder("person")),
    part("Type, language and formats", holder("formats")),
    part("Signing in", holder("sign-in")),
    part("Groups", `${holder("group-list")}${search}${holder("group-found")}`),
    part("Access permissions", holder("access")),
    part("Administrator rights", holder("rights")),
    part("Your changes", holder("changes")),
  ];
  return page({
    band: { title: "Edit User", place },
    help: HELP.usersAndGroups,
    body: `<div class="stay"><div id="save" class="bar"></div></div><div id="notice" role="status"></div><div id="form">${holder("decide")}${holder("who")}${sections.join("")}</div>`,
    script: SCRIPT,
    nonce,
    cspSource,
  });
}
