// What the page Create Similar User holds: the user that the new one is like, and what was typed. It never holds the password.
// It never calls CPQ, and it is about a person: never log it.

import type { AccessPermission, CpqCompany, CpqGroup, CpqUser } from "../shared/cpq-users.ts";
import { copyForNewUser } from "../shared/user-edit.ts";
import type { AdminRight, NewUser, UserForChange } from "../shared/user-edit.ts";
import { permissionChoices, readForm, siteChoices } from "../shared/user-form.ts";
import type { TypedForm, UserChoices } from "../shared/user-form.ts";
import type { UserChangeResult } from "./change-user.ts";
import { knownGroups, minusGroup, plusGroup } from "./user-edit-session.ts";
import { isUserCreated, newUserNoticeOf } from "./webviews/user-notice-html.ts";
import type { UserNotice } from "./webviews/user-notice-html.ts";

export interface NewUserSession {
  /** The user that the new one is like, as CPQ had it when the page opened. */
  source: UserForChange;
  /** Shown, and not ticked. */
  rightsOfSource: readonly AdminRight[];
  draft: NewUser;
  choices: UserChoices;
  permissions: readonly AccessPermission[];
  notice: UserNotice | null;
  /** CPQ has the new user: the page must not create it again. */
  isCreated: boolean;
}

export function startNewUser(source: UserForChange, users: readonly CpqUser[]): NewUserSession {
  const { user: draft, rightsOfSource } = copyForNewUser(source);
  return { source, rightsOfSource, draft, choices: siteChoices(users, source.values), permissions: permissionChoices(users, source.values), notice: null, isCreated: false };
}

/** The page can send anything: the company counts only when it was fetched. */
export function withTypedUser(session: NewUserSession, typed: TypedForm, companies: readonly CpqCompany[]): NewUserSession {
  const { login, company } = (typeof typed.fields === "object" && typed.fields !== null ? typed.fields : {}) as Readonly<Record<string, unknown>>;
  const { draft } = session;
  const own = { login: typeof login === "string" ? login : draft.login, company: companies.find((one) => one.login === company)?.login ?? draft.company };
  return { ...session, draft: { ...draft, ...readForm(draft, typed, { ...session, known: session.source.values }), ...own } };
}

export const withNewGroup = (session: NewUserSession, key: unknown, groups: readonly CpqGroup[]): NewUserSession =>
  ({ ...session, draft: plusGroup(session.draft, key, knownGroups(session.source.values, groups)) });
export const withoutNewGroup = (session: NewUserSession, key: unknown): NewUserSession => ({ ...session, draft: minusGroup(session.draft, key) });

/** What was typed stays, whatever CPQ answered. */
export const afterCreate = (session: NewUserSession, result: UserChangeResult): NewUserSession =>
  (result.state === "stopped" ? session : { ...session, notice: newUserNoticeOf(result), isCreated: isUserCreated(result) });
