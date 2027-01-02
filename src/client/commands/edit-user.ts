// "Edit User...": one page for each user, where the fields, groups, access permissions and rights of a CPQ user are changed.
// The page sends what is typed and gets its parts back; user-edit-session.ts holds it. No name, login or email goes to a log line or a notification.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { personName, userKey } from "../../shared/cpq-users.ts";
import type { CpqGroup, CpqUser, UserId } from "../../shared/cpq-users.ts";
import { placeFor } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { companyTitle, directoryOf } from "../../shared/user-directory.ts";
import type { UserForChange } from "../../shared/user-edit.ts";
import { actionOfEdit, editQuestion } from "../../shared/user-question.ts";
import { onDidChangeAccess } from "../access-gate.ts";
import { onPage } from "../action-scope.ts";
import { onDidChangeUser, readUserForChange, sendUserChange } from "../change-user.ts";
import type { ChangedUser, ChangeUserDeps } from "../change-user.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { ownerKey } from "../cpq-tasks.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import { afterChange, newSession, rebased, withCpqValue, withGroup, withoutGroup, withTyped, withUnsent } from "../user-edit-session.ts";
import type { EditSession } from "../user-edit-session.ts";
import type { UsersPlace, UsersStore } from "../users-store.ts";
import { editUserDraw, editUserHtml } from "../webviews/edit-user-html.ts";
import type { EditUserState } from "../webviews/edit-user-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

export interface EditUserDeps extends ChangeUserDeps {
  users: ChangeUserDeps["users"] & Pick<UsersStore, "onDidChange">;
}

/** The argument of `argano.bml.editUser`, as a user row of the CPQ Explorer has it. */
export interface EditUserRow {
  customerName?: string;
  environmentName?: string;
  userKey?: string;
}

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

const CLOSED_PAGE = "A change of a CPQ user did not end as expected, and its page is closed. Open the user again to see what CPQ has now.";
const keyOf = ({ customer, environment }: UsersPlace, id: UserId): string => `${environmentKey(customer, environment)} ${userKey(id)}`;

class EditUserPage {
  readonly panel: vscode.WebviewPanel;
  private readonly deps: EditUserDeps;
  private readonly selected: SelectedEnvironment;
  private readonly place: UsersPlace;
  private session: EditSession;
  private groupText = "";
  private isBusy = false;
  private isClosed = false;
  /** The place that the band shows. */
  private shownPlace: EnvironmentPlace;

  constructor(deps: EditUserDeps, selected: SelectedEnvironment, user: UserForChange, onClosed: () => void) {
    this.deps = deps;
    this.selected = selected;
    this.place = { customer: selected.customer, environment: selected.environment.name };
    this.shownPlace = placeFor(selected.customer, selected.environment);
    this.session = newSession(user, this.fetched().users);
    this.panel = vscode.window.createWebviewPanel("argano.bml.editUser", this.title(), vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    const listeners = this.listen();
    this.panel.onDidDispose(() => {
      this.isClosed = true;
      for (const listener of listeners) listener.dispose();
      onClosed();
    });
    this.panel.webview.onDidReceiveMessage(onPage("editUser", (message: PageMessage) => this.receive(message)));
    this.render();
  }

  private listen(): vscode.Disposable[] {
    return [
      this.deps.users.onDidChange(() => void this.draw()),
      onDidChangeAccess(() => void this.draw()),
      onDidChangeUser((changed) => this.followChange(changed)),
      vscode.workspace.onDidChangeConfiguration((event) => this.followSettings(event)),
    ];
  }

  private fetched(): { users: readonly CpqUser[]; groups: readonly CpqGroup[] } {
    return this.deps.users.dataOf(this.place) ?? { users: [], groups: [] };
  }

  private title(): string {
    return `Edit User: ${personName(this.session.before.user)}`;
  }

  private render(): void {
    this.panel.webview.html = editUserHtml({ place: this.shownPlace, groupText: this.groupText, nonce: randomBytes(16).toString("hex"), cspSource: this.panel.webview.cspSource });
  }

  private followSettings(event: vscode.ConfigurationChangeEvent): void {
    if (!event.affectsConfiguration("argano")) return;
    const now = this.deps.service.findEnvironment(this.place.customer, this.place.environment);
    // Another address or login: this user is not of that site.
    if (now === null || ownerKey(now) !== ownerKey(this.selected)) return this.panel.dispose();
    const place = placeFor(now.customer, now.environment);
    if (JSON.stringify(place) === JSON.stringify(this.shownPlace)) return void this.draw();
    // Only the band is another one. What is typed is kept here, and the new page asks for it.
    this.shownPlace = place;
    this.render();
  }

  /** A change from elsewhere, such as the users of a group. The own one is handled where it was sent. */
  private followChange({ place, id, now }: ChangedUser): void {
    if (this.isBusy || now === null || keyOf(place, id) !== keyOf(this.place, this.session.before.user)) return;
    this.session = rebased(this.session, now, this.fetched().users);
    void this.draw();
  }

  private state(): EditUserState {
    const { session, groupText, isBusy } = this;
    const data = this.deps.users.dataOf(this.place);
    const { company } = session.before.user;
    return {
      session, groupText, isBusy, ...this.fetched(), company: data === null ? company : companyTitle(directoryOf(data), company),
      whyNot: whyNotChangeUser(this.deps.service, this.place, "edit", session.before.own),
    };
  }

  private async draw(): Promise<void> {
    if (this.isClosed) return;
    this.panel.title = this.title();
    await this.panel.webview.postMessage(editUserDraw(this.state()));
  }

  private async receive(message: PageMessage): Promise<void> {
    if (message.type === "ready") return this.draw();
    if (this.isBusy) return;
    if (message.type === "save") return this.save();
    if (this.edit(message)) await this.draw();
  }

  /** What only changes the page. False for a message that it does not know. */
  private edit({ type, version, fields, permissions, key, index, text }: PageMessage): boolean {
    const { users, groups } = this.fetched();
    if (type === "typed") this.session = withTyped(this.session, version, { fields, permissions });
    else if (type === "groupText") this.groupText = typeof text === "string" ? text : "";
    else if (type === "addGroup") this.session = withGroup(this.session, key, groups);
    else if (type === "removeGroup") this.session = withoutGroup(this.session, key);
    else if (type === "useCpq") this.session = withCpqValue(this.session, index, users);
    else if (type === "putBack") this.session = withUnsent(this.session, users);
    else return false;
    return true;
  }

  private async save(): Promise<void> {
    this.isBusy = true;
    try {
      await this.draw();
      await this.askAndSend();
    } finally {
      this.isBusy = false;
      await this.draw();
    }
  }

  private async askAndSend(): Promise<void> {
    const { service } = this.deps;
    const { before, draft } = this.session;
    if (stopForUserChange(service, this.place, actionOfEdit(before.values, draft), before.own)) return;
    const { message, detail, button } = editQuestion(this.shownPlace, before, draft, this.fetched().users);
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Changing the user on CPQ..." }, () => sendUserChange(this.deps, this.place, { kind: "edit", before, wanted: draft }));
    this.session = afterChange(this.session, draft, result, this.fetched().users);
    // Nobody would see on the page that it did not work.
    if (this.isClosed && this.session.notice !== null && this.session.notice.kind !== "ok") void showErrorMessage(CLOSED_PAGE);
  }
}

export class EditUserPages implements vscode.Disposable {
  private readonly deps: EditUserDeps;
  private readonly pages = new Map<string, EditUserPage>();
  private readonly opening = new Set<string>();

  constructor(deps: EditUserDeps) {
    this.deps = deps;
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is open. False when there is no page. */
  async show(row: EditUserRow = {}): Promise<boolean> {
    const place = { customer: row.customerName ?? "", environment: row.environmentName ?? "" };
    const user = this.deps.users.dataOf(place)?.users.find((one) => userKey(one) === row.userKey);
    if (user === undefined) {
      void showWarningMessage("This user is not in the last fetch. Get the users and groups again first.");
      return false;
    }
    const key = keyOf(place, user);
    const open = this.pages.get(key);
    if (open !== undefined) {
      open.panel.reveal();
      return true;
    }
    if (this.opening.has(key) || stopForUserChange(this.deps.service, place, "edit", "no")) return false;
    this.opening.add(key);
    try {
      return await this.open(place, user, key);
    } finally {
      this.opening.delete(key);
    }
  }

  private async open(place: UsersPlace, user: CpqUser, key: string): Promise<boolean> {
    const find = (): SelectedEnvironment | null => this.deps.service.findEnvironment(place.customer, place.environment);
    const selected = find();
    const read = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Reading the user from CPQ..." }, () => readUserForChange(this.deps, place, user));
    if (typeof read === "string") void showErrorMessage(read);
    const now = find();
    // The settings can be about another site by now.
    if (read === null || typeof read === "string" || selected === null || now === null || ownerKey(now) !== ownerKey(selected)) return false;
    this.pages.set(key, new EditUserPage(this.deps, now, read, () => this.pages.delete(key)));
    return true;
  }

  dispose(): void {
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
