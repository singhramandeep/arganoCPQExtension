// "BML: Show Users and Groups": one page for each environment with its CPQ users, its groups and what changed. The page reads
// the stored data; only Show All Details asks CPQ, for one user, `GroupAccessReader`, for the access of groups, and a change of who is in a
// group. No name, login or email goes to a log line or a notification.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { environmentTitle, placeFor } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import { isSameSite, siteIdOf, userKey } from "../../shared/cpq-users.ts";
import type { CpqGroup, CpqUser, UserDetails, UsersAndGroups } from "../../shared/cpq-users.ts";
import type { UserChanges } from "../../shared/user-changes.ts";
import { directoryOf } from "../../shared/user-directory.ts";
import type { UserDirectory } from "../../shared/user-directory.ts";
import { ACTIVITY_BUTTONS, GROUP_COLUMNS, NEW_GROUP_VIEW, NEW_USER_VIEW, parseGroupFilters, parseUserFilters, USER_COLUMNS, withActivity, withColumn } from "../../shared/user-search.ts";
import type { ActivityButton, GroupColumn, GroupFilters, UserColumn, UserFilters } from "../../shared/user-search.ts";
import { onDidChangeAccess } from "../access-gate.ts";
import { onPage } from "../action-scope.ts";
import { onDidChangeUser } from "../change-user.ts";
import { resolvePassword, resolveSelectedEnvironment } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { CpqHttpError, fetchUserDetails } from "../cpq-api.ts";
import { ownerKey } from "../cpq-tasks.ts";
import { showErrorMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { GroupAccessReader, OTHER_SITE } from "../group-access.ts";
import { changeMembership, pickGroup, pickUser } from "../group-membership.ts";
import { openScriptAtLine } from "../open-script.ts";
import { withElapsed } from "../progress.ts";
import type { StepLock } from "../step-lock.ts";
import { stopForUserChange, whyNotChangeUser } from "../user-change-gate.ts";
import { changeUserStatus } from "../user-status.ts";
import type { UserRowArgument } from "../user-page-opener.ts";
import { exportFromPage } from "../users-export.ts";
import type { UserReferenceSearches } from "../user-reference-searches.ts";
import type { UsersPlace, UsersStore } from "../users-store.ts";
import { CHANGES_STEP } from "../webviews/changes-tab-html.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";
import { usersAndGroupsHtml, usersPageDraw } from "../webviews/users-and-groups-html.ts";
import type { UserNotice } from "../webviews/user-notice-html.ts";
import { USERS_TABS } from "../webviews/users-pieces-html.ts";
import type { ListName, UsersPageState, UsersTab } from "../webviews/users-pieces-html.ts";
import { deleteUsersAndGroups } from "./delete-users-and-groups.ts";
import { environmentArgument } from "./get-all-code.ts";

export interface UserPagesDeps {
  service: EnvironmentService;
  users: UsersStore<UserChanges>;
  references: UserReferenceSearches;
  lock: StepLock;
  output: vscode.OutputChannel;
}

/** What the page opens with: a tab, if wanted with filters, or the details of a user (`userKey`) or a group (`groupKey`). */
export type UserPagesTarget = { tab: "users"; filters?: Partial<UserFilters> } | { tab: "groups"; filters?: Partial<GroupFilters> } | { tab: "changes" } | { user: string } | { group: string };

/** The argument of `argano.bml.showUsersAndGroups`, as a row of the CPQ Explorer gives it. */
export interface UserPagesRow {
  customerName?: string;
  environmentName?: string;
  target?: UserPagesTarget;
}

export interface OpenedByLink extends UsersPlace {
  kind: "user" | "group";
  /** `userKey` or `groupKey`. */
  key: string;
}

const openedByLink = new vscode.EventEmitter<OpenedByLink>();
/** The user clicked a link to a user or a group on the page: the moment to select its row in the CPQ Explorer. */
export const onDidOpenByLink = openedByLink.event;

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;
type OwnState = Omit<UsersPageState, "folder" | "signIn" | "place" | "directory" | "references" | "now" | "changes" | "access" | "whyNotChange">;

/** The buttons about one user that run a command of the CPQ Explorer, with the name of the command. */
const USER_COMMANDS: readonly unknown[] = ["editUser", "createSimilarUser", "resetUserPassword", "inactivateUser", "activateUser"];

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
const listOf = (value: unknown): ListName | null => (value === "users" || value === "groups" ? value : null);

class UsersPage {
  readonly panel: vscode.WebviewPanel;
  private readonly deps: UserPagesDeps;
  private readonly selected: SelectedEnvironment;
  private readonly place: UsersPlace;
  private readonly closed = new AbortController();
  private readonly details = new Map<string, UserDetails>();
  private readonly access: GroupAccessReader;
  private state: OwnState = { tab: "users", users: NEW_USER_VIEW, groups: NEW_GROUP_VIEW, openUser: null, openGroup: null, memberText: "", details: this.details, changesAt: null, changesShown: CHANGES_STEP, notice: null };
  private isChanging = false;
  private prepared: { data: UsersAndGroups; directory: UserDirectory } | null = null;

  constructor(deps: UserPagesDeps, selected: SelectedEnvironment, target: UserPagesTarget | undefined, onClosed: () => void) {
    const { customer, environment } = selected;
    this.deps = deps;
    this.selected = selected;
    this.place = { customer, environment: environment.name };
    this.access = new GroupAccessReader(deps, this.place, this.closed.signal, () => void this.draw());
    this.panel = vscode.window.createWebviewPanel("argano.bml.usersAndGroups", `Users and Groups: ${environmentTitle(environment)}`, vscode.ViewColumn.Active, { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true });
    const listeners = this.listen();
    this.panel.onDidDispose(() => {
      this.closed.abort();
      this.details.clear();
      for (const listener of listeners) listener.dispose();
      onClosed();
    });
    this.panel.webview.onDidReceiveMessage(onPage("users", (message: PageMessage) => this.receive(message)));
    this.open(target);
    this.panel.webview.html = usersAndGroupsHtml({ state: this.fullState(), nonce: randomBytes(16).toString("hex"), cspSource: this.panel.webview.cspSource });
  }

  /** For a page that is open already. */
  async show(target: UserPagesTarget | undefined): Promise<void> {
    this.panel.reveal();
    this.open(target);
    for (const list of ["users", "groups"] as const) await this.post({ type: "setText", list, text: this.state[list].filters.text });
    await this.draw();
  }

  /** How a change of a user ended. */
  async tell(notice: UserNotice): Promise<void> {
    this.change({ notice });
    await this.draw();
  }

  private listen(): vscode.Disposable[] {
    const { users, references } = this.deps;
    return [
      users.onDidChange(() => void this.draw()),
      references.onDidChange(({ customer, environment }) => {
        if (customer === this.place.customer && environment === this.place.environment) void this.draw();
      }),
      onDidChangeAccess(() => void this.draw()),
      onDidChangeUser(({ place, id }) => {
        // What Show All Details read is old now.
        if (place.customer === this.place.customer && place.environment === this.place.environment && this.details.delete(userKey(id))) void this.draw();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => this.followSettings(event)),
    ];
  }

  private followSettings(event: vscode.ConfigurationChangeEvent): void {
    if (!event.affectsConfiguration("argano")) return;
    const { customer, environment } = this.selected;
    const now = this.deps.service.findEnvironment(customer, environment.name);
    // Another address, login or type: this page is about a site that is not there any more. With another tag or mode its band is wrong.
    const isSame = now !== null && ownerKey(now) === ownerKey(this.selected) && JSON.stringify(placeFor(customer, now.environment)) === JSON.stringify(placeFor(customer, environment));
    if (!isSame) return this.panel.dispose();
    // Whether production users can be changed is a setting too.
    void this.draw();
  }

  private open(target: UserPagesTarget | undefined): void {
    if (target === undefined) return;
    if ("user" in target) return this.openUser(target.user);
    if ("group" in target) return this.openGroup(target.group);
    this.change({ tab: target.tab });
    if (target.tab === "changes") this.change({ changesAt: null, changesShown: CHANGES_STEP });
    else if (target.filters !== undefined) this.setFilters(target.tab, target.filters);
    // The row of a list opens the list.
    else this.change(target.tab === "users" ? { openUser: null } : { openGroup: null });
  }

  private change(more: Partial<OwnState>): void {
    this.state = { ...this.state, ...more };
  }

  private openUser(key: string): void {
    this.change({ tab: "users", openUser: key });
  }

  private openGroup(key: string): void {
    this.change({ tab: "groups", openGroup: key, memberText: "" });
    this.access.opened(key);
  }

  private setFilters(list: ListName, raw: unknown): void {
    const { users, groups } = this.state;
    if (list === "users") this.change({ users: { ...users, filters: parseUserFilters(raw) }, openUser: null });
    else this.change({ groups: { ...groups, filters: parseGroupFilters(raw) }, openGroup: null });
  }

  private showActivity(name: string): void {
    if (Object.hasOwn(ACTIVITY_BUTTONS, name)) this.change({ users: withActivity(this.state.users, name as ActivityButton), openUser: null });
  }

  private sort(list: ListName, column: string): void {
    const { users, groups } = this.state;
    if (list === "users" && Object.hasOwn(USER_COLUMNS, column)) this.change({ users: withColumn(users, column as UserColumn) });
    if (list === "groups" && Object.hasOwn(GROUP_COLUMNS, column)) this.change({ groups: withColumn(groups, column as GroupColumn) });
  }

  /** The data of now, prepared once for each fetch. */
  private directory(): UserDirectory | null {
    const data = this.deps.users.dataOf(this.place);
    if (data !== this.prepared?.data) {
      if (data?.fetchedAt !== this.prepared?.data.fetchedAt) {
        this.details.clear();
        this.access.forgetFailures();
      }
      this.prepared = data === null ? null : { data, directory: directoryOf(data) };
    }
    return this.prepared?.directory ?? null;
  }

  private fullState(): UsersPageState {
    const { users, references } = this.deps;
    const directory = this.directory();
    const { service } = this.deps;
    return {
      ...this.state, folder: service.environmentFolder(this.place.customer, this.place.environment), signIn: this.selected.environment, place: placeFor(this.selected.customer, this.selected.environment), directory,
      references: references.stateOf(this.place), now: Date.now(), changes: users.changesOf(this.place), access: this.access.state(), whyNotChange: whyNotChangeUser(service, this.place, "edit", "no"),
    };
  }

  private async draw(): Promise<void> {
    await this.post(usersPageDraw(this.fullState()));
  }

  private async post(message: object): Promise<void> {
    if (!this.closed.signal.aborted) await this.panel.webview.postMessage(message);
  }

  private async receive(message: PageMessage): Promise<void> {
    const { type } = message;
    const row = { customerName: this.place.customer, environmentName: this.place.environment };
    if (type === "fetch") return void (await vscode.commands.executeCommand("argano.bml.getUsersAndGroups", row));
    if (type === "deleteData") return void (await deleteUsersAndGroups(this.deps, row));
    if (type === "searchScripts") return this.deps.references.start(this.place);
    if (type === "openScript") return this.openScript(message);
    if (type === "showAllDetails") return this.showAllDetails(textOf(message.key));
    if (type === "readAccess") return this.access.read(textOf(message.key));
    if (type === "loadAllAccess") return this.access.loadAll();
    if (type === "export") return this.export(message.list);
    if (USER_COMMANDS.includes(type)) return void (await vscode.commands.executeCommand(`argano.bml.${textOf(type)}`, { ...row, userKey: textOf(message.key) }));
    if (type === "addGroup" || type === "removeGroup" || type === "addUser" || type === "removeUser") return this.changeGroup(type, message);
    if (this.navigate(message)) await this.draw();
  }

  /** Puts one user in one group, or takes it out. A second click while the first one runs does nothing. */
  private async changeGroup(type: "addGroup" | "removeGroup" | "addUser" | "removeUser", message: PageMessage): Promise<void> {
    if (this.isChanging) return;
    this.isChanging = true;
    try {
      const pair = await this.membersOf(type, message);
      if (pair === null) return;
      const notice = await changeMembership(this.deps, this.place, { ...pair, isAdded: type === "addGroup" || type === "addUser" });
      this.change({ notice });
      await this.draw();
    } finally {
      this.isChanging = false;
    }
  }

  /** The user and the group of a button. What the button does not say is asked. */
  private async membersOf(type: string, { key, user, group }: PageMessage): Promise<{ user: CpqUser; group: CpqGroup } | null> {
    const directory = this.directory();
    if (directory === null) return null;
    const isOfUser = type === "addGroup" || type === "removeGroup";
    const knownUser = directory.userByKey.get(textOf(isOfUser ? key : user))?.user;
    const knownGroup = directory.groupByKey.get(textOf(isOfUser ? group : key))?.group;
    const isAsked = type === "addGroup" || type === "addUser";
    // Before the choice, so that nobody chooses for nothing.
    if (isAsked && stopForUserChange(this.deps.service, this.place, "edit", "no")) return null;
    const chosenUser = type === "addUser" && knownGroup !== undefined ? await pickUser(knownGroup, directory.data) : knownUser;
    const chosenGroup = type === "addGroup" && knownUser !== undefined ? await pickGroup(knownUser, directory.data) : knownGroup;
    return chosenUser === undefined || chosenGroup === undefined ? null : { user: chosenUser, group: chosenGroup };
  }

  /** What only changes the page. False when there is nothing to draw. */
  private navigate({ type, ...message }: PageMessage): boolean {
    const [key, list] = [textOf(message.key), listOf(message.list)];
    if (type === "ready") return true;
    // It was about what was open.
    if (type !== "members") this.change({ notice: null });
    if (type === "tab") this.change({ tab: USERS_TABS.find((tab): tab is UsersTab => tab === message.tab) ?? this.state.tab });
    else if (type === "filter" || type === "summary") list !== null && this.setFilters(list, message.filters);
    else if (type === "activity") this.showActivity(textOf(message.name));
    else if (type === "sort") list !== null && this.sort(list, textOf(message.column));
    else if (type === "openUser" || type === "openGroup") this.followLink(type === "openUser" ? "user" : "group", key);
    else if (type === "back") this.change(this.state.tab === "users" ? { openUser: null } : { openGroup: null, memberText: "" });
    else if (type === "members" && key === this.state.openGroup) this.change({ memberText: textOf(message.text) });
    else if (type === "chooseChanges") this.change({ changesAt: textOf(message.date), changesShown: CHANGES_STEP });
    else if (type === "moreChanges") this.change({ changesShown: this.state.changesShown + CHANGES_STEP });
    else return false;
    return true;
  }

  private followLink(kind: OpenedByLink["kind"], key: string): void {
    const directory = this.directory();
    if ((kind === "user" ? directory?.userByKey : directory?.groupByKey)?.has(key) !== true) return;
    if (kind === "user") this.openUser(key);
    else this.openGroup(key);
    openedByLink.fire({ ...this.place, kind, key });
  }

  private async export(list: unknown): Promise<void> {
    const state = this.fullState();
    const tab = USERS_TABS.find((name) => name === list);
    if (tab === undefined || state.directory === null) return;
    await exportFromPage({ ...state, directory: state.directory }, tab, { place: this.deps.service.labelOf(this.place.customer, this.place.environment), output: this.deps.output });
  }

  private async openScript({ path, line }: PageMessage): Promise<void> {
    const root = this.deps.service.environmentFolder(this.place.customer, this.place.environment);
    if (root !== null && typeof path === "string" && typeof line === "number") await openScriptAtLine(root, path, line, this.deps.output);
  }

  /** Reads one user. The answer stays on this page only. */
  private async showAllDetails(key: string): Promise<void> {
    const directory = this.directory();
    const user = directory?.userByKey.get(key)?.user;
    const now = this.deps.service.findEnvironment(this.selected.customer, this.selected.environment.name);
    if (directory === null || user === undefined || now === null) return;
    if (!isSameSite(directory.data, { site: siteIdOf(now.environment.url) })) return void showErrorMessage(OTHER_SITE);
    const password = await resolvePassword(this.deps.service, now);
    if (password === null) return;
    const fetchedAt = this.prepared?.data.fetchedAt;
    const cancelled = new AbortController();
    const signal = AbortSignal.any([cancelled.signal, this.closed.signal]);
    try {
      const details = await withElapsed({ location: vscode.ProgressLocation.Notification, title: "Reading all details of the user...", cancellable: true }, (_progress, token) => {
        token.onCancellationRequested(() => cancelled.abort());
        return fetchUserDetails(now.environment, password, user, signal);
      });
      // A newer fetch came in between: the details would stand beside other data.
      if (signal.aborted || this.directory()?.data.fetchedAt !== fetchedAt) return;
      this.details.set(key, details);
      await this.draw();
    } catch (error) {
      if (signal.aborted) return;
      // The text of the error can quote what CPQ says about the user.
      const status = error instanceof CpqHttpError ? ` (HTTP ${error.status})` : "";
      log(this.deps.output, `All details of a user of ${this.deps.service.labelOf(this.place.customer, this.place.environment)} could not be read${status}`);
      void showErrorMessage(`The details could not be read from CPQ${status}. The user can be gone: select Fetch Again to see.`);
    }
  }
}

export class UserPages implements vscode.Disposable {
  private readonly deps: UserPagesDeps;
  private readonly pages = new Map<string, UsersPage>();
  private readonly changing = new Set<string>();

  constructor(deps: UserPagesDeps) {
    this.deps = deps;
  }

  /** Opens the page of an environment, or shows the one that is open. Without an environment the user picks one. */
  async show(row?: UserPagesRow): Promise<boolean> {
    const selected = await resolveSelectedEnvironment(this.deps.service, this.deps.output, row?.customerName === undefined ? undefined : environmentArgument(row));
    if (selected === null) return false;
    const key = environmentKey(selected.customer, selected.environment.name);
    const open = this.pages.get(key);
    // Scripts can have changed since the last search.
    void this.deps.references.start({ customer: selected.customer, environment: selected.environment.name });
    if (open === undefined) this.pages.set(key, new UsersPage(this.deps, selected, row?.target, () => this.pages.delete(key)));
    else await open.show(row?.target);
    return true;
  }

  /** Inactivates or activates a user, from the page or the CPQ Explorer. A second click while the first one runs does nothing. */
  async changeStatus(row: UserRowArgument = {}, isActivated: boolean): Promise<void> {
    const key = JSON.stringify([row.customerName, row.environmentName, row.userKey]);
    if (this.changing.has(key)) return;
    this.changing.add(key);
    try {
      const notice = await changeUserStatus(this.deps, row, isActivated);
      if (notice !== null) await this.tell(row, notice, isActivated);
    } finally {
      this.changing.delete(key);
    }
  }

  /** On the page when it is in sight. Otherwise a success is a message without the name, and everything else opens the user there. */
  private async tell(row: UserRowArgument, notice: UserNotice, isActivated: boolean): Promise<void> {
    const { customerName = "", environmentName = "", userKey: user = "" } = row;
    const pageOf = (): UsersPage | undefined => this.pages.get(environmentKey(customerName, environmentName));
    if (pageOf()?.panel.visible !== true) {
      if (notice.kind === "ok") return void vscode.window.showInformationMessage(`The user is ${isActivated ? "active" : "inactive"} now on ${this.deps.service.labelOf(customerName, environmentName)}.`);
      await this.show({ customerName, environmentName, target: { user } });
    }
    await pageOf()?.tell(notice);
  }

  dispose(): void {
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
