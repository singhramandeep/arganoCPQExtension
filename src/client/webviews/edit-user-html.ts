// The page that edits a CPQ user. Its script is in user-page-script.ts. Every value of CPQ is escaped here or in user-form-html.ts.

import { isActive, personName } from "../../shared/cpq-users.ts";
import type { CpqCompany, CpqGroup, CpqUser } from "../../shared/cpq-users.ts";
import { sharedLoginProblem } from "../../shared/cpq-user-writes.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { companyLabels, NOT_KNOWN } from "../../shared/user-directory.ts";
import { editProblems, editWarnings, questionRows } from "../../shared/user-edit.ts";
import { lockOutText } from "../../shared/user-gate.ts";
import type { EditSession } from "../user-edit-session.ts";
import { bullets, escapeHtml, facts, note, page, part, table } from "./html.ts";
import { choiceFieldsHtml, groupListHtml, groupMatchesHtml, groupSearchHtml, permissionFieldsHtml, personFieldsHtml, rightFieldsHtml, signInFieldsHtml } from "./user-form-html.ts";
import { noticeHtml } from "./user-notice-html.ts";
import { USER_PAGE_SCRIPT } from "./user-page-script.ts";
import type { UserPageDraw } from "./user-page-script.ts";
import { actButton } from "./users-pieces-html.ts";

/** Everything that the page shows; the command owns it. */
export interface EditUserState {
  session: EditSession;
  /** Of the last fetch. */
  groups: readonly CpqGroup[];
  users: readonly CpqUser[];
  companies: readonly CpqCompany[];
  /** Of this user, in words. */
  company: string;
  groupText: string;
  isBusy: boolean;
  /** Why nothing can be saved now, whatever is typed. */
  whyNot: string | null;
}

const cells = (values: readonly string[]): string => values.map((value) => `<td>${escapeHtml(value)}</td>`).join("");

function saveHtml({ session: { before, draft }, groups, users, whyNot, isBusy }: EditUserState, changes: number): string {
  const problems = editProblems(before, draft, { groups, users });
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

const NO_PERMISSIONS = `${NOT_KNOWN}. CPQ did not send the complete list of the access permissions of this user, so they cannot be changed here: CPQ removes what is missing in a list that it gets.`;

const formHtml = ({ before, draft, choices, permissions }: EditSession): Record<string, string> => ({
  person: personFieldsHtml(draft, before.values),
  formats: choiceFieldsHtml(draft, choices, before.values),
  "sign-in": signInFieldsHtml(draft, before.values),
  access: permissionFieldsHtml(permissions, draft, NO_PERMISSIONS),
  rights: rightFieldsHtml(draft, before.values, lockOutText("removeUserAdmin", before.own)),
});

export function editUserDraw(state: EditUserState): UserPageDraw {
  const { session, groups, users, companies, groupText, isBusy } = state;
  const { before, draft, notice, version } = session;
  const rows = questionRows(before.values, draft);
  const shown = { groups, companyOf: companyLabels({ data: { companies, groups } }), whyNot: sharedLoginProblem(before.user, users) };
  const parts = {
    save: saveHtml(state, rows.length),
    notice: noticeHtml(notice),
    decide: decideHtml(session),
    who: whoHtml(state),
    "group-list": groupListHtml(draft, before.values, shown),
    "group-found": groupMatchesHtml(draft, shown, groupText),
    changes: changesHtml(state, rows),
  };
  return { type: "draw", version, isBusy, parts, form: formHtml(session) };
}

const holder = (id: string): string => `<div id="${id}"></div>`;

export interface EditUserFrame {
  place: EnvironmentPlace;
  groupText: string;
  nonce: string;
  cspSource: string;
}

/** The frame; the parts are sent after the page says that it is ready. */
export function editUserHtml({ place, groupText, nonce, cspSource }: EditUserFrame): string {
  const sections = [
    part("Person", holder("person")),
    part("Type, language and formats", holder("formats")),
    part("Signing in", holder("sign-in")),
    part("Groups", `${holder("group-list")}${groupSearchHtml(groupText)}${holder("group-found")}`),
    part("Access permissions", holder("access")),
    part("Administrator rights", holder("rights")),
    part("Your changes", holder("changes")),
  ];
  return page({
    band: { title: "Edit User", place },
    help: HELP.usersAndGroups,
    body: `<div class="stay"><div id="save" class="bar"></div></div><div id="notice" role="status"></div><div id="form">${holder("decide")}${holder("who")}${sections.join("")}</div>`,
    script: USER_PAGE_SCRIPT,
    nonce,
    cspSource,
  });
}
