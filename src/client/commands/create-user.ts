// "Create Similar User...": a page with the values of one CPQ user for a new one. The password is only in the page; here it is in
// the one message that creates the user, and nowhere else. No name, login or email goes to a log line or a notification.

import * as vscode from "vscode";
import { userKey } from "../../shared/cpq-users.ts";
import type { UserId, UsersAndGroups } from "../../shared/cpq-users.ts";
import type { ChosenPassword } from "../../shared/cpq-user-writes.ts";
import { newUserProblems } from "../../shared/user-edit.ts";
import { createQuestion } from "../../shared/user-question.ts";
import { onPage } from "../action-scope.ts";
import { sendUserChange } from "../change-user.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { afterCreate, startNewUser, withNewGroup, withoutNewGroup, withTypedUser } from "../new-user-session.ts";
import type { NewUserSession } from "../new-user-session.ts";
import { chosenPassword, PasswordPart } from "../password-part.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import { OpenUserPages, USER_PAGE_OPTIONS, UserPageWindow } from "../user-page-window.ts";
import type { OpenedUser, PageMessage } from "../user-page-window.ts";
import type { UsersPlace } from "../users-store.ts";
import { createUserDraw, createUserHtml, createUserTitle } from "../webviews/create-user-html.ts";
import type { EditUserDeps } from "./edit-user.ts";

export interface CreateUserDeps extends EditUserDeps {
  /** The folder `resources` of the extension. */
  resources: string;
}

const CLOSED_PAGE = "A CPQ user was not created as expected, and the page is closed. Get the users and groups again to see what CPQ has now.";

class CreateUserPage {
  readonly window: UserPageWindow;
  private readonly deps: CreateUserDeps;
  private readonly place: UsersPlace;
  private readonly password: PasswordPart;
  private session: NewUserSession;
  private groupText = "";

  constructor(deps: CreateUserDeps, { place, selected, user }: OpenedUser) {
    this.deps = deps;
    this.place = place;
    this.session = startNewUser(user, this.fetched().users);
    this.password = new PasswordPart({ resources: deps.resources, output: deps.output, post: (message) => this.window.post(message), user: () => this.nameOfDraft() });
    this.window = new UserPageWindow({
      service: deps.service, selected,
      panel: vscode.window.createWebviewPanel("argano.bml.createUser", createUserTitle(this.session), vscode.ViewColumn.Active, USER_PAGE_OPTIONS),
      html: (frame) => {
        this.password.reset();
        return createUserHtml({ ...frame, session: this.session, groupText: this.groupText });
      },
      draw: () => this.draw(),
      receive: onPage("createUser", (message: PageMessage) => this.receive(message)),
      listeners: [deps.users.onDidChange(() => void this.draw())],
      // The user is there, and the page only stays for its password.
      isFinished: () => this.session.isCreated,
    });
  }

  private fetched(): Pick<UsersAndGroups, "users" | "groups" | "companies"> {
    return this.deps.users.dataOf(this.place) ?? { users: [], groups: [], companies: [] };
  }

  private nameOfDraft(): { login: string; firstName: string; lastName: string } {
    const { login, firstName, lastName } = this.session.draft;
    return { login, firstName: firstName ?? "", lastName: lastName ?? "" };
  }

  private async draw(): Promise<void> {
    const { session, groupText, password, window: { isBusy } } = this;
    const whyNot = whyNotChangeUser(this.deps.service, this.place, "create", "no");
    await this.window.post(createUserDraw({ session, groupText, isBusy, ...this.fetched(), whyNot, passwordProblem: password.problem, passwordParts: password.parts() }));
  }

  private async receive(message: PageMessage): Promise<void> {
    const { type } = message;
    if (type === "ready") return this.draw();
    if (type !== "copyPassword" && (this.window.isBusy || this.session.isCreated)) return;
    if (type === "create") {
      const password = chosenPassword(message);
      return this.window.whileBusy(async () => void (password !== null && (await this.askAndSend(password))));
    }
    if ((await this.password.receive(message)) || this.edit(message)) await this.draw();
  }

  /** What only changes the page. False for a message that it does not know. */
  private edit({ type, fields, permissions, key, text }: PageMessage): boolean {
    const { groups, companies } = this.fetched();
    if (type === "typed") this.session = withTypedUser(this.session, { fields, permissions }, companies);
    else if (type === "groupText") this.groupText = typeof text === "string" ? text : "";
    else if (type === "addGroup") this.session = withNewGroup(this.session, key, groups);
    else if (type === "removeGroup") this.session = withoutNewGroup(this.session, key);
    else return false;
    return true;
  }

  private async askAndSend(password: ChosenPassword): Promise<void> {
    const { deps, place, session: { draft, source } } = this;
    const fetched = this.fetched();
    if (newUserProblems(draft, source.values, fetched.users).length > 0 || stopForUserChange(deps.service, place, "create", "no")) return;
    const { message, detail, button } = createQuestion(this.window.shownPlace, { user: draft, source, isEmailed: password.isEmailed, passwordWarnings: this.password.warnings }, fetched);
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Creating the user on CPQ..." }, () => sendUserChange(deps, place, { kind: "create", user: draft, source: source.values, password }));
    this.session = afterCreate(this.session, result);
    if (this.session.isCreated && result.state === "sent" && result.now !== null) this.showDetails(result.now.user);
    // Nobody would see on the page that it did not work.
    if (this.window.isClosed && this.session.notice !== null && this.session.notice.kind !== "ok") void showErrorMessage(CLOSED_PAGE);
  }

  /** In the page Users and Groups. This page stays, because the user may still need the password. */
  private showDetails(user: UserId): void {
    void vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: this.place.customer, environmentName: this.place.environment, target: { user: userKey(user) } });
  }
}

export class CreateUserPages implements vscode.Disposable {
  private readonly pages: OpenUserPages;

  constructor(deps: CreateUserDeps) {
    this.pages = new OpenUserPages(deps, "create", (opened) => new CreateUserPage(deps, opened).window);
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is not finished. False when there is no page. */
  show(row: UserRowArgument = {}): Promise<boolean> {
    return this.pages.show(row);
  }

  dispose(): void {
    this.pages.dispose();
  }
}
