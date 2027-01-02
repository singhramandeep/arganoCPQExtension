// "Create Similar User...": a page with the values of one CPQ user for a new one. The password is only in the page; here it is in
// the one message that creates the user, and nowhere else. No name, login or email goes to a log line or a notification.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { userKey } from "../../shared/cpq-users.ts";
import type { UserId, UsersAndGroups } from "../../shared/cpq-users.ts";
import type { ChosenPassword } from "../../shared/cpq-user-writes.ts";
import { placeFor } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { UserForChange } from "../../shared/user-edit.ts";
import { newUserProblems } from "../../shared/user-edit.ts";
import { createQuestion } from "../../shared/user-question.ts";
import { onDidChangeAccess } from "../access-gate.ts";
import { onPage } from "../action-scope.ts";
import { sendUserChange } from "../change-user.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { ownerKey } from "../cpq-tasks.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { afterCreate, startNewUser, withNewGroup, withoutNewGroup, withTypedUser } from "../new-user-session.ts";
import type { NewUserSession } from "../new-user-session.ts";
import { chosenPassword, PasswordPart } from "../password-part.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import { readForPage, userOfRow } from "../user-page-opener.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import type { UsersPlace } from "../users-store.ts";
import { createUserDraw, createUserHtml, createUserTitle } from "../webviews/create-user-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";
import type { EditUserDeps } from "./edit-user.ts";

export interface CreateUserDeps extends EditUserDeps {
  /** The folder `resources` of the extension. */
  resources: string;
}

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

const CLOSED_PAGE = "A CPQ user was not created as expected, and the page is closed. Get the users and groups again to see what CPQ has now.";
const keyOf = ({ customer, environment }: UsersPlace, id: UserId): string => `${environmentKey(customer, environment)} ${userKey(id)}`;

class CreateUserPage {
  readonly panel: vscode.WebviewPanel;
  private readonly deps: CreateUserDeps;
  private readonly selected: SelectedEnvironment;
  private readonly place: UsersPlace;
  private readonly password: PasswordPart;
  private session: NewUserSession;
  private groupText = "";
  private isBusy = false;
  private isClosed = false;
  /** The place that the band shows. */
  private shownPlace: EnvironmentPlace;

  constructor(deps: CreateUserDeps, selected: SelectedEnvironment, source: UserForChange, onClosed: () => void) {
    this.deps = deps;
    this.selected = selected;
    this.place = { customer: selected.customer, environment: selected.environment.name };
    this.shownPlace = placeFor(selected.customer, selected.environment);
    this.session = startNewUser(source, this.fetched().users);
    // Kept while it is hidden, because the password is only in its fields. Nothing of it is left when it is closed.
    this.panel = vscode.window.createWebviewPanel("argano.bml.createUser", createUserTitle(this.session), vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    this.password = new PasswordPart({ resources: deps.resources, output: deps.output, post: (message) => this.post(message), user: () => this.nameOfDraft() });
    const listeners = [
      deps.users.onDidChange(() => void this.draw()),
      onDidChangeAccess(() => void this.draw()),
      vscode.workspace.onDidChangeConfiguration((event) => void (event.affectsConfiguration("argano") && this.followSettings())),
    ];
    this.panel.onDidDispose(() => {
      this.isClosed = true;
      for (const listener of listeners) listener.dispose();
      onClosed();
    });
    this.panel.webview.onDidReceiveMessage(onPage("createUser", (message: PageMessage) => this.receive(message)));
    this.render();
  }

  /** The user is there, and the page only stays for its password. */
  get isCreated(): boolean {
    return this.session.isCreated;
  }

  private fetched(): Pick<UsersAndGroups, "users" | "groups" | "companies"> {
    return this.deps.users.dataOf(this.place) ?? { users: [], groups: [], companies: [] };
  }

  private nameOfDraft(): { login: string; firstName: string; lastName: string } {
    const { login, firstName, lastName } = this.session.draft;
    return { login, firstName: firstName ?? "", lastName: lastName ?? "" };
  }

  private async post(message: object): Promise<void> {
    if (!this.isClosed) await this.panel.webview.postMessage(message);
  }

  private render(): void {
    this.password.reset();
    this.panel.webview.html = createUserHtml({ session: this.session, place: this.shownPlace, groupText: this.groupText, nonce: randomBytes(16).toString("hex"), cspSource: this.panel.webview.cspSource });
  }

  /** Drawing the whole page again empties the password, so that waits while a user is created, and never comes after it. */
  private followSettings(): void {
    if (this.isCreated) return void this.draw();
    const now = this.deps.service.findEnvironment(this.place.customer, this.place.environment);
    // Another address or login: the page is about another site.
    if (now === null || ownerKey(now) !== ownerKey(this.selected)) return this.panel.dispose();
    const place = placeFor(now.customer, now.environment);
    if (this.isBusy || JSON.stringify(place) === JSON.stringify(this.shownPlace)) return void this.draw();
    this.shownPlace = place;
    this.render();
  }

  private async draw(): Promise<void> {
    const { session, groupText, isBusy, password } = this;
    const whyNot = whyNotChangeUser(this.deps.service, this.place, "create", "no");
    await this.post(createUserDraw({ session, groupText, isBusy, ...this.fetched(), whyNot, passwordProblem: password.problem, passwordParts: password.parts() }));
  }

  private async receive(message: PageMessage): Promise<void> {
    const { type } = message;
    if (type === "ready") return this.draw();
    if (type !== "copyPassword" && (this.isBusy || this.isCreated)) return;
    if (type === "create") return this.create(chosenPassword(message));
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

  private async create(password: ChosenPassword | null): Promise<void> {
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
    const { deps, place, session: { draft, source } } = this;
    const fetched = this.fetched();
    if (newUserProblems(draft, source.values, fetched.users).length > 0 || stopForUserChange(deps.service, place, "create", "no")) return;
    const { message, detail, button } = createQuestion(this.shownPlace, { user: draft, source, isEmailed: password.isEmailed, passwordWarnings: this.password.warnings }, fetched);
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Creating the user on CPQ..." }, () => sendUserChange(deps, place, { kind: "create", user: draft, source: source.values, password }));
    this.session = afterCreate(this.session, result);
    if (this.isCreated && result.state === "sent" && result.now !== null) this.showDetails(result.now.user);
    // Nobody would see on the page that it did not work.
    if (this.isClosed && this.session.notice !== null && this.session.notice.kind !== "ok") void showErrorMessage(CLOSED_PAGE);
  }

  /** In the page Users and Groups. This page stays, because the user may still need the password. */
  private showDetails(user: UserId): void {
    void vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: this.place.customer, environmentName: this.place.environment, target: { user: userKey(user) } });
  }
}

export class CreateUserPages implements vscode.Disposable {
  private readonly deps: CreateUserDeps;
  /** With the key of the user that the new one is like. */
  private readonly pages = new Map<CreateUserPage, string>();
  private readonly opening = new Set<string>();

  constructor(deps: CreateUserDeps) {
    this.deps = deps;
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is not finished. False when there is no page. */
  async show(row: UserRowArgument = {}): Promise<boolean> {
    const found = userOfRow(this.deps, row);
    if (found === null) return false;
    const key = keyOf(found.place, found.user);
    const open = [...this.pages].find(([page, of]) => of === key && !page.isCreated)?.[0];
    if (open !== undefined) {
      open.panel.reveal();
      return true;
    }
    if (this.opening.has(key) || stopForUserChange(this.deps.service, found.place, "create", "no")) return false;
    this.opening.add(key);
    try {
      const read = await readForPage(this.deps, found);
      if (read === null) return false;
      const page: CreateUserPage = new CreateUserPage(this.deps, read.selected, read.user, () => this.pages.delete(page));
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
