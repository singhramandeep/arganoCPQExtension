// The page that gives a CPQ user a new password. Its script is in user-page-script.ts and its password in password-part-html.ts.
// The password is never in what is drawn. Every value of CPQ is escaped here.

import { isActive, personName } from "../../shared/cpq-users.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { NOT_KNOWN } from "../../shared/user-directory.ts";
import type { UserForChange } from "../../shared/user-edit.ts";
import { INACTIVE_PASSWORD } from "../../shared/user-question.ts";
import { escapeHtml, facts, note, page, part } from "./html.ts";
import { passwordPartHtml, PASSWORD_SCRIPT } from "./password-part-html.ts";
import { noticeHtml } from "./user-notice-html.ts";
import type { UserNotice } from "./user-notice-html.ts";
import { USER_PAGE_SCRIPT } from "./user-page-script.ts";
import type { UserPageDraw } from "./user-page-script.ts";

/** Everything that the page shows; the command owns it. The password is not in it. */
export interface ResetPasswordState {
  /** As CPQ had the user when it was read last. */
  user: UserForChange;
  company: string;
  notice: UserNotice | null;
  isBusy: boolean;
  /** CPQ has the new password; the page only stays so that it can be copied. */
  isDone: boolean;
  /** Why the password cannot be reset now, whatever is typed. */
  whyNot: string | null;
  /** Why the password cannot be sent, or null. */
  passwordProblem: string | null;
  /** The parts of the password fields. */
  passwordParts: Readonly<Record<string, string>>;
}

export const resetPasswordTitle = ({ user }: UserForChange): string => `Reset Password: ${personName(user)}`;

function whyOff({ isDone, isBusy, whyNot, passwordProblem }: ResetPasswordState): string | null {
  if (isDone) return "The password is changed. It stays on this page until you close it.";
  return isBusy ? "Changing the password..." : (whyNot ?? passwordProblem);
}

function saveHtml(state: ResetPasswordState): string {
  const why = whyOff(state);
  return `<button type="button" class="primary" data-act="reset"${why === null ? "" : " disabled"}>Reset Password...</button><span role="status">${escapeHtml(why ?? "Ready to send.")}</span>`;
}

function whoHtml({ user: { user }, company }: ResetPasswordState): string {
  const status = isActive(user);
  const rows = [["Login", user.login], ["Email", user.email ?? NOT_KNOWN], ["Company", company], ["Status", status === null ? NOT_KNOWN : status ? "Active" : "Inactive"]] as const;
  return part(personName(user), `${facts(rows.map(([title, value]) => [title, escapeHtml(value)]))}${status === false ? note(escapeHtml(INACTIVE_PASSWORD), "warning") : ""}`);
}

export function resetPasswordDraw(state: ResetPasswordState): UserPageDraw {
  return { type: "draw", version: 1, isBusy: state.isBusy || state.isDone, parts: { save: saveHtml(state), notice: noticeHtml(state.notice), who: whoHtml(state), ...state.passwordParts }, form: {} };
}

/** The frame; the parts are sent after the page says that it is ready. */
export function resetPasswordHtml({ place, nonce, cspSource }: { place: EnvironmentPlace; nonce: string; cspSource: string }): string {
  return page({
    band: { title: "Reset Password", place },
    help: HELP.usersAndGroups,
    body: `<div class="stay"><div id="save" class="bar"></div></div><div id="notice" role="status"></div><div id="form"><div id="who"></div></div>${passwordPartHtml()}`,
    script: `${USER_PAGE_SCRIPT}${PASSWORD_SCRIPT}`,
    nonce,
    cspSource,
  });
}
