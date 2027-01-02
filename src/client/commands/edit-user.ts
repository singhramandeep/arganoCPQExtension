// "Edit User...": one page for each user, where the fields, groups, access permissions and rights of a CPQ user are changed.
// The page sends what is typed and gets its parts back; user-edit-session.ts holds it. No name, login or email goes to a log line or a notification.

import * as vscode from "vscode";
import { personName } from "../../shared/cpq-users.ts";
import type { UsersAndGroups } from "../../shared/cpq-users.ts";
import { companyTitle } from "../../shared/user-directory.ts";
import { actionOfEdit, editQuestion } from "../../shared/user-question.ts";
import { onPage } from "../action-scope.ts";
import { onDidChangeUser, sendUserChange } from "../change-user.ts";
import type { ChangedUser, ChangeUserDeps } from "../change-user.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { withElapsed } from "../progress.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import { afterChange, newSession, rebased, withCpqValue, withGroup, withoutGroup, withTyped, withUnsent } from "../user-edit-session.ts";
import type { EditSession } from "../user-edit-session.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import { OpenUserPages, USER_PAGE_OPTIONS, userPageKey, UserPageWindow } from "../user-page-window.ts";
import type { OpenedUser, PageMessage } from "../user-page-window.ts";
import type { UsersPlace, UsersStore } from "../users-store.ts";
import { editUserDraw, editUserHtml } from "../webviews/edit-user-html.ts";
import type { EditUserState } from "../webviews/edit-user-html.ts";

export interface EditUserDeps extends ChangeUserDeps {
  users: ChangeUserDeps["users"] & Pick<UsersStore, "onDidChange">;
}

const CLOSED_PAGE = "A change of a CPQ user did not end as expected, and its page is closed. Open the user again to see what CPQ has now.";

class EditUserPage {
  readonly window: UserPageWindow;
  private readonly deps: EditUserDeps;
  private readonly place: UsersPlace;
  private session: EditSession;
  private groupText = "";

  constructor(deps: EditUserDeps, { place, selected, user }: OpenedUser) {
    this.deps = deps;
    this.place = place;
    this.session = newSession(user, this.fetched().users);
    this.window = new UserPageWindow({
      service: deps.service, selected,
      panel: vscode.window.createWebviewPanel("argano.bml.editUser", this.title(), vscode.ViewColumn.Active, USER_PAGE_OPTIONS),
      // What is typed is kept here, and a page that is drawn again asks for it.
      html: (frame) => editUserHtml({ ...frame, groupText: this.groupText }),
      draw: () => this.draw(),
      receive: onPage("editUser", (message: PageMessage) => this.receive(message)),
      listeners: [deps.users.onDidChange(() => void this.draw()), onDidChangeUser((changed) => this.followChange(changed))],
    });
  }

  private fetched(): Pick<UsersAndGroups, "users" | "groups" | "companies"> {
    return this.deps.users.dataOf(this.place) ?? { users: [], groups: [], companies: [] };
  }

  private title(): string {
    return `Edit User: ${personName(this.session.before.user)}`;
  }

  /** A change from elsewhere, such as the users of a group. The own one is handled where it was sent. */
  private followChange({ place, id, now }: ChangedUser): void {
    if (this.window.isBusy || now === null || userPageKey(place, id) !== userPageKey(this.place, this.session.before.user)) return;
    this.session = rebased(this.session, now, this.fetched().users);
    void this.draw();
  }

  private state(): EditUserState {
    const { session, groupText, window: { isBusy } } = this;
    const data = this.fetched();
    return {
      session, groupText, isBusy, ...data, company: companyTitle({ data }, session.before.user.company),
      whyNot: whyNotChangeUser(this.deps.service, this.place, "edit", session.before.own),
    };
  }

  private async draw(): Promise<void> {
    this.window.setTitle(this.title());
    await this.window.post(editUserDraw(this.state()));
  }

  private async receive(message: PageMessage): Promise<void> {
    if (message.type === "ready") return this.draw();
    if (this.window.isBusy) return;
    if (message.type === "save") return this.window.whileBusy(() => this.askAndSend());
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

  private async askAndSend(): Promise<void> {
    const { service } = this.deps;
    const { before, draft } = this.session;
    if (stopForUserChange(service, this.place, actionOfEdit(before.values, draft), before.own)) return;
    const { message, detail, button } = editQuestion(this.window.shownPlace, before, draft, this.fetched().users);
    if ((await showWarningMessage(message, { modal: true, detail }, button)) !== button) return;
    const result = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Changing the user on CPQ..." }, () => sendUserChange(this.deps, this.place, { kind: "edit", before, wanted: draft }));
    this.session = afterChange(this.session, draft, result, this.fetched().users);
    // Nobody would see on the page that it did not work.
    if (this.window.isClosed && this.session.notice !== null && this.session.notice.kind !== "ok") void showErrorMessage(CLOSED_PAGE);
  }
}

export class EditUserPages implements vscode.Disposable {
  private readonly pages: OpenUserPages;

  constructor(deps: EditUserDeps) {
    this.pages = new OpenUserPages(deps, "edit", (opened) => new EditUserPage(deps, opened).window);
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is open. False when there is no page. */
  show(row: UserRowArgument = {}): Promise<boolean> {
    return this.pages.show(row);
  }

  dispose(): void {
    this.pages.dispose();
  }
}
