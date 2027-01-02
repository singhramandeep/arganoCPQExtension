// The page that creates a CPQ user like another one. Its script is in user-page-script.ts and its password in password-part-html.ts.
// Every value of CPQ is escaped here or in user-form-html.ts.

import { personName } from "../../shared/cpq-users.ts";
import type { CpqCompany, CpqGroup, CpqUser } from "../../shared/cpq-users.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { companyLabels } from "../../shared/user-directory.ts";
import { fieldTitle, newUserProblems, newUserWarnings } from "../../shared/user-edit.ts";
import type { NewUserSession } from "../new-user-session.ts";
import { bullets, escapeHtml, note, page, part } from "./html.ts";
import { passwordPartHtml, PASSWORD_SCRIPT } from "./password-part-html.ts";
import { choiceFieldsHtml, groupListHtml, groupMatchesHtml, groupSearchHtml, permissionFieldsHtml, personFieldsHtml, rightFieldsHtml, signInFieldsHtml } from "./user-form-html.ts";
import type { GroupsShown } from "./user-form-html.ts";
import { noticeHtml } from "./user-notice-html.ts";
import { USER_PAGE_SCRIPT } from "./user-page-script.ts";
import type { UserPageDraw } from "./user-page-script.ts";

/** Everything that the page shows; the command owns it. The password is not in it. */
export interface CreateUserState {
  session: NewUserSession;
  /** Of the last fetch. */
  groups: readonly CpqGroup[];
  users: readonly CpqUser[];
  companies: readonly CpqCompany[];
  groupText: string;
  isBusy: boolean;
  /** Why nobody can be created now, whatever is typed. */
  whyNot: string | null;
  /** Why the password cannot be sent, or null. */
  passwordProblem: string | null;
  /** The parts of the password fields. */
  passwordParts: Readonly<Record<string, string>>;
}

export const createUserTitle = ({ source }: NewUserSession): string => `New user like ${personName(source.user)}`;

function whyOff({ session: { draft, source, isCreated }, users, isBusy, whyNot, passwordProblem }: CreateUserState): string | null {
  if (isCreated) return "The user is created. The password stays on this page until you close it.";
  if (isBusy) return "Creating...";
  if (whyNot !== null) return whyNot;
  const problems = [...newUserProblems(draft, source.values, users), ...(passwordProblem === null ? [] : [passwordProblem])];
  return problems.length === 0 ? null : problems.join(" ");
}

function saveHtml(state: CreateUserState): string {
  const why = whyOff(state);
  return `<button type="button" class="primary" data-act="create"${why === null ? "" : " disabled"}>Create User...</button><span role="status">${escapeHtml(why ?? "Ready to create.")}</span>`;
}

function accountHtml({ session: { draft }, companies }: CreateUserState): string {
  const known = companies.some(({ login }) => login === draft.company) ? companies : [{ login: draft.company, name: null }, ...companies];
  const options = known.map(({ login, name }) => `<option value="${escapeHtml(login)}"${login === draft.company ? " selected" : ""}>${escapeHtml(name || login)}</option>`);
  const login = `<div class="field"><label for="field-login">Login</label><input type="text" id="field-login" data-field="login" value="${escapeHtml(draft.login)}"></div>`;
  return `<p>Login, first name, last name and email are needed. These are not copied: the phone, the external SSO ID and the administrator rights. You can change everything that is copied.</p><div class="fields">${login}<div class="field"><label for="field-company">Company</label><select id="field-company" data-field="company">${options.join("")}</select></div></div>`;
}

function rightsHtml({ source, rightsOfSource, draft }: NewUserSession): string {
  const copied = rightsOfSource.length === 0 ? "" : note(`<strong>${escapeHtml(personName(source.user))} has these rights: ${escapeHtml(rightsOfSource.map(fieldTitle).join(", "))}.</strong> They are not ticked. Tick each one that the new user must have as well.`, "warning");
  // Without a right that is not known: a new user has each right or not.
  return `${copied}${rightFieldsHtml(draft, { ...draft, isUserAdmin: false, isAccessAdmin: false, isApplicationAdmin: false, isProxy: false }, null)}`;
}

function groupsHtml({ draft }: NewUserSession, shown: GroupsShown): string {
  if (draft.groups === null) return "<p>The groups of the other user are not known, so they are not copied. Add the groups after the user is created.</p>";
  // Nothing is added or taken away yet: each group is only a group of the new user.
  return groupListHtml(draft, draft, shown);
}

function warningsHtml({ session: { draft, source }, groups, users }: CreateUserState): string {
  const warnings = newUserWarnings(draft, source, groups, users);
  return warnings.length === 0 ? "" : note(bullets(warnings), "warning");
}

export function createUserDraw(state: CreateUserState): UserPageDraw {
  const { session, groups, companies, groupText, isBusy, passwordParts } = state;
  const { draft, source, choices, permissions, notice, isCreated } = session;
  const shown = { groups, companyOf: companyLabels({ data: { companies, groups } }), whyNot: null };
  const parts = {
    save: saveHtml(state),
    notice: noticeHtml(notice),
    "group-list": groupsHtml(session, shown),
    "group-found": groupMatchesHtml(draft, shown, groupText),
    warnings: warningsHtml(state),
    ...passwordParts,
  };
  // The phone and the SSO ID of the other user are left out on purpose, so they are empty here and not unknown.
  const form = {
    person: `${accountHtml(state)}${personFieldsHtml(draft, draft)}`,
    formats: choiceFieldsHtml(draft, choices, source.values),
    "sign-in": signInFieldsHtml(draft, { ...source.values, externalSsoId: draft.externalSsoId }),
    access: permissionFieldsHtml(permissions, draft, "The access permissions of the other user are not known, so they are not copied."),
    rights: rightsHtml(session),
  };
  // The fields are never filled from elsewhere while the page is open.
  return { type: "draw", version: 1, isBusy: isBusy || isCreated, parts, form };
}

const holder = (id: string): string => `<div id="${id}"></div>`;

export interface CreateUserFrame {
  session: NewUserSession;
  place: EnvironmentPlace;
  groupText: string;
  nonce: string;
  cspSource: string;
}

/** The frame; the parts are sent after the page says that it is ready. */
export function createUserHtml({ session, place, groupText, nonce, cspSource }: CreateUserFrame): string {
  const sections = [
    part("Person", holder("person")),
    part("Type, language and formats", holder("formats")),
    part("Signing in", holder("sign-in")),
    part("Groups", `${holder("group-list")}${groupSearchHtml(groupText)}${holder("group-found")}`),
    part("Access permissions", holder("access")),
    part("Administrator rights", holder("rights")),
  ];
  return page({
    band: { title: createUserTitle(session), place },
    help: HELP.usersAndGroups,
    // The password is outside the form, which takes no clicks any more after the user is created.
    body: `<div class="stay"><div id="save" class="bar"></div></div><div id="notice" role="status"></div><div id="form">${sections.join("")}</div>${passwordPartHtml()}${holder("warnings")}`,
    script: `${USER_PAGE_SCRIPT}${PASSWORD_SCRIPT}`,
    nonce,
    cspSource,
  });
}
