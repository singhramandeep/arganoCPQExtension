// "Reset Password...": a page that gives one CPQ user a new password. The password is only in the page; here it is in the one
// message that sends it, and nowhere else. No name, login or email goes to a log line or a notification.

import * as vscode from "vscode";
import type { ChosenPassword } from "../../shared/cpq-user-writes.ts";
import { companyTitle } from "../../shared/user-directory.ts";
import type { UserForChange } from "../../shared/user-edit.ts";
import { passwordQuestion } from "../../shared/user-question.ts";
import { onPage } from "../action-scope.ts";
import { onDidChangeUser, sendUserChange } from "../change-user.ts";
import type { ChangedUser } from "../change-user.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { chosenPassword, PasswordPart } from "../password-part.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import { OpenUserPages, USER_PAGE_OPTIONS, userPageKey, UserPageWindow } from "../user-page-window.ts";
import type { OpenedUser, PageMessage } from "../user-page-window.ts";
import type { UsersPlace } from "../users-store.ts";
import { resetPasswordDraw, resetPasswordHtml, resetPasswordTitle } from "../webviews/reset-password-html.ts";
import { noticeOf } from "../webviews/user-notice-html.ts";
import type { UserNotice } from "../webviews/user-notice-html.ts";
import type { CreateUserDeps } from "./create-user.ts";

const CLOSED_PAGE = "A password was not reset as expected, and the page is closed. It is not certain which password the user has now: reset it again.";

class ResetPasswordPage {
  readonly window: UserPageWindow;
  private readonly deps: CreateUserDeps;
  private readonly place: UsersPlace;
  private readonly password: PasswordPart;
  private user: UserForChange;
  private notice: UserNotice | null = null;
  private isDone = false;

  constructor(deps: CreateUserDeps, { place, selected, user }: OpenedUser) {
    this.deps = deps;
    this.place = place;
    this.user = user;
    this.password = new PasswordPart({ resources: deps.resources, output: deps.output, post: (message) => this.window.post(message), user: () => this.nameOfUser() });
    this.window = new UserPageWindow({
      service: deps.service, selected,
      panel: vscode.window.createWebviewPanel("argano.bml.resetPassword", resetPasswordTitle(user), vscode.ViewColumn.Active, USER_PAGE_OPTIONS),
      html: (frame) => {
        this.password.reset();
        return resetPasswordHtml(frame);
      },
      draw: () => this.draw(),
      receive: onPage("resetPassword", (message: PageMessage) => this.receive(message)),
      listeners: [onDidChangeUser((changed) => this.followChange(changed))],
      // CPQ has the new password, and the page only stays for it.
      isFinished: () => this.isDone,
    });
  }

  private nameOfUser(): { login: string; firstName: string; lastName: string } {
    const { login, firstName, lastName } = this.user.user;
    return { login, firstName: firstName ?? "", lastName: lastName ?? "" };
  }

  /** The user was edited, inactivated or activated elsewhere. */
  private followChange({ place, id, now }: ChangedUser): void {
    if (now === null || userPageKey(place, id) !== userPageKey(this.place, this.user.user)) return;
    this.user = now;
    void this.draw();
  }

  private async draw(): Promise<void> {
    const { user, notice, isDone, password, window: { isBusy } } = this;
    const { company } = user.user;
    const data = this.deps.users.dataOf(this.place);
    this.window.setTitle(resetPasswordTitle(user));
    await this.window.post(resetPasswordDraw({
      user, notice, isBusy, isDone, company: data === null ? company : companyTitle({ data }, company),
      whyNot: whyNotChangeUser(this.deps.service, this.place, "resetPassword", user.own), passwordProblem: password.problem, passwordParts: password.parts(),
    }));
  }

  private async receive(message: PageMessage): Promise<void> {
    const { type } = message;
    if (type === "ready") return this.draw();
    if (type !== "copyPassword" && (this.window.isBusy || this.isDone)) return;
    if (type === "reset") {
      const password = chosenPassword(message);
      return this.window.whileBusy(async () => void (password !== null && (await this.askAndSend(password))));
    }
    if (await this.password.receive(message)) await this.draw();
  }

  private async askAndSend(password: ChosenPassword): Promise<void> {
    const { deps, place, user } = this;
    if (stopForUserChange(deps.service, place, "resetPassword", user.own)) return;
    const { message, detail, button } = passwordQuestion(this.window.shownPlace, user, { isEmailed: password.isEmailed, warnings: this.password.warnings });
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Changing the password on CPQ..." }, () => sendUserChange(deps, place, { kind: "password", user: user.user, password }));
    this.isDone = result.state === "sent" && result.outcome === "done";
    this.notice = noticeOf(result) ?? this.notice;
    // Nobody would see on the page that it did not work.
    if (this.window.isClosed && !this.isDone && result.state !== "stopped") void showErrorMessage(CLOSED_PAGE);
  }
}

export class ResetPasswordPages implements vscode.Disposable {
  private readonly pages: OpenUserPages;

  constructor(deps: CreateUserDeps) {
    this.pages = new OpenUserPages(deps, "resetPassword", (opened) =>
      // Only the user as CPQ has it now says for certain whether it is the own login.
      stopForUserChange(deps.service, opened.place, "resetPassword", opened.user.own) ? null : new ResetPasswordPage(deps, opened).window);
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is not finished. False when there is no page. */
  show(row: UserRowArgument = {}): Promise<boolean> {
    return this.pages.show(row);
  }

  dispose(): void {
    this.pages.dispose();
  }
}
