// "Reset Password...": a page that gives one CPQ user a new password. The password is only in the page; here it is in the one
// message that sends it, and nowhere else. No name, login or email goes to a log line or a notification.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { userKey } from "../../shared/cpq-users.ts";
import type { UserId } from "../../shared/cpq-users.ts";
import type { ChosenPassword } from "../../shared/cpq-user-writes.ts";
import { placeFor } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { companyTitle } from "../../shared/user-directory.ts";
import type { UserForChange } from "../../shared/user-edit.ts";
import { passwordQuestion } from "../../shared/user-question.ts";
import { onDidChangeAccess } from "../access-gate.ts";
import { onPage } from "../action-scope.ts";
import { onDidChangeUser, sendUserChange } from "../change-user.ts";
import type { ChangedUser } from "../change-user.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { ownerKey } from "../cpq-tasks.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { chosenPassword, PasswordPart } from "../password-part.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import { readForPage, userOfRow } from "../user-page-opener.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import type { UsersPlace } from "../users-store.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";
import { resetPasswordDraw, resetPasswordHtml, resetPasswordTitle } from "../webviews/reset-password-html.ts";
import { noticeOf } from "../webviews/user-notice-html.ts";
import type { UserNotice } from "../webviews/user-notice-html.ts";
import type { CreateUserDeps } from "./create-user.ts";

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

const CLOSED_PAGE = "A password was not reset as expected, and the page is closed. It is not certain which password the user has now: reset it again.";
const keyOf = ({ customer, environment }: UsersPlace, id: UserId): string => `${environmentKey(customer, environment)} ${userKey(id)}`;

class ResetPasswordPage {
  readonly panel: vscode.WebviewPanel;
  /** CPQ has the new password, and the page only stays for it. */
  isDone = false;
  private readonly deps: CreateUserDeps;
  private readonly selected: SelectedEnvironment;
  private readonly place: UsersPlace;
  private readonly password: PasswordPart;
  private user: UserForChange;
  private notice: UserNotice | null = null;
  private isBusy = false;
  private isClosed = false;
  /** The place that the band shows. */
  private shownPlace: EnvironmentPlace;

  constructor(deps: CreateUserDeps, selected: SelectedEnvironment, user: UserForChange, onClosed: () => void) {
    this.deps = deps;
    this.selected = selected;
    this.place = { customer: selected.customer, environment: selected.environment.name };
    this.shownPlace = placeFor(selected.customer, selected.environment);
    this.user = user;
    // Kept while it is hidden, because the password is only in its fields. Nothing of it is left when it is closed.
    this.panel = vscode.window.createWebviewPanel("argano.bml.resetPassword", resetPasswordTitle(user), vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    this.password = new PasswordPart({ resources: deps.resources, output: deps.output, post: (message) => this.post(message), user: () => this.nameOfUser() });
    const listeners = [
      onDidChangeAccess(() => void this.draw()),
      onDidChangeUser((changed) => this.followChange(changed)),
      vscode.workspace.onDidChangeConfiguration((event) => void (event.affectsConfiguration("argano") && this.followSettings())),
    ];
    this.panel.onDidDispose(() => {
      this.isClosed = true;
      for (const listener of listeners) listener.dispose();
      onClosed();
    });
    this.panel.webview.onDidReceiveMessage(onPage("resetPassword", (message: PageMessage) => this.receive(message)));
    this.render();
  }

  private nameOfUser(): { login: string; firstName: string; lastName: string } {
    const { login, firstName, lastName } = this.user.user;
    return { login, firstName: firstName ?? "", lastName: lastName ?? "" };
  }

  private async post(message: object): Promise<void> {
    if (!this.isClosed) await this.panel.webview.postMessage(message);
  }

  private render(): void {
    this.password.reset();
    this.panel.webview.html = resetPasswordHtml({ place: this.shownPlace, nonce: randomBytes(16).toString("hex"), cspSource: this.panel.webview.cspSource });
  }

  /** Drawing the whole page again empties the password, so that waits while it is sent, and never comes after it. */
  private followSettings(): void {
    if (this.isDone) return void this.draw();
    const now = this.deps.service.findEnvironment(this.place.customer, this.place.environment);
    // Another address or login: this user is not of that site.
    if (now === null || ownerKey(now) !== ownerKey(this.selected)) return this.panel.dispose();
    const place = placeFor(now.customer, now.environment);
    if (this.isBusy || JSON.stringify(place) === JSON.stringify(this.shownPlace)) return void this.draw();
    this.shownPlace = place;
    this.render();
  }

  /** The user was edited, inactivated or activated elsewhere. */
  private followChange({ place, id, now }: ChangedUser): void {
    if (now === null || keyOf(place, id) !== keyOf(this.place, this.user.user)) return;
    this.user = now;
    void this.draw();
  }

  private async draw(): Promise<void> {
    const { user, notice, isBusy, isDone, password } = this;
    const { company } = user.user;
    const data = this.deps.users.dataOf(this.place);
    if (!this.isClosed) this.panel.title = resetPasswordTitle(user);
    await this.post(resetPasswordDraw({
      user, notice, isBusy, isDone, company: data === null ? company : companyTitle({ data }, company),
      whyNot: whyNotChangeUser(this.deps.service, this.place, "resetPassword", user.own), passwordProblem: password.problem, passwordParts: password.parts(),
    }));
  }

  private async receive(message: PageMessage): Promise<void> {
    const { type } = message;
    if (type === "ready") return this.draw();
    if (type !== "copyPassword" && (this.isBusy || this.isDone)) return;
    if (type === "reset") return this.reset(chosenPassword(message));
    if (await this.password.receive(message)) await this.draw();
  }

  private async reset(password: ChosenPassword | null): Promise<void> {
    this.isBusy = true;
    try {
      await this.draw();
      if (password !== null) await this.askAndSend(password);
    } finally {
      this.isBusy = false;
      if (!this.isClosed) this.followSettings();
    }
  }

  private async askAndSend(password: ChosenPassword): Promise<void> {
    const { deps, place, user } = this;
    if (stopForUserChange(deps.service, place, "resetPassword", user.own)) return;
    const { message, detail, button } = passwordQuestion(this.shownPlace, user, { isEmailed: password.isEmailed, warnings: this.password.warnings });
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Changing the password on CPQ..." }, () => sendUserChange(deps, place, { kind: "password", user: user.user, password }));
    this.isDone = result.state === "sent" && result.outcome === "done";
    this.notice = noticeOf(result) ?? this.notice;
    // Nobody would see on the page that it did not work.
    if (this.isClosed && !this.isDone && result.state !== "stopped") void showErrorMessage(CLOSED_PAGE);
  }
}

export class ResetPasswordPages implements vscode.Disposable {
  private readonly deps: CreateUserDeps;
  private readonly pages = new Map<ResetPasswordPage, string>();
  private readonly opening = new Set<string>();

  constructor(deps: CreateUserDeps) {
    this.deps = deps;
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is not finished. False when there is no page. */
  async show(row: UserRowArgument = {}): Promise<boolean> {
    const { service } = this.deps;
    const found = userOfRow(this.deps, row);
    if (found === null) return false;
    const key = keyOf(found.place, found.user);
    const open = [...this.pages].find(([page, of]) => of === key && !page.isDone)?.[0];
    if (open !== undefined) {
      open.panel.reveal();
      return true;
    }
    if (this.opening.has(key) || stopForUserChange(service, found.place, "resetPassword", "no")) return false;
    this.opening.add(key);
    try {
      const read = await readForPage(this.deps, found);
      // Only the user as CPQ has it now says for certain whether it is the own login.
      if (read === null || stopForUserChange(service, found.place, "resetPassword", read.user.own)) return false;
      const page: ResetPasswordPage = new ResetPasswordPage(this.deps, read.selected, read.user, () => this.pages.delete(page));
      this.pages.set(page, key);
      return true;
    } finally {
      this.opening.delete(key);
    }
  }

  dispose(): void {
    for (const { panel } of [...this.pages.keys()]) panel.dispose();
  }
}
