// What the pages that edit, create or reset the password of a CPQ user have in common: the window with its band, which follows
// the settings, and the list of the windows that are open. What is on a page, and when it may be opened, is in the page itself.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { userKey } from "../shared/cpq-users.ts";
import type { UserId } from "../shared/cpq-users.ts";
import { placeFor, samePlace } from "../shared/environment-tags.ts";
import { environmentKey } from "../shared/environments.ts";
import type { EnvironmentPlace } from "../shared/environments.ts";
import type { UserForChange } from "../shared/user-edit.ts";
import type { UserAction } from "../shared/user-gate.ts";
import { onDidChangeAccess } from "./access-gate.ts";
import type { ChangeUserDeps } from "./change-user.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { ownerKey } from "./cpq-tasks.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { stopForUserChange } from "./user-change-gate.ts";
import { readForPage, userOfRow } from "./user-page-opener.ts";
import type { UserRowArgument } from "./user-page-opener.ts";
import type { UsersPlace } from "./users-store.ts";
import { PAGE_OPTIONS } from "./webviews/options.ts";

/** The page can send anything, so each value is checked where it is used. */
export type PageMessage = Readonly<Record<string, unknown>>;

/** Kept while it is hidden: what is typed, such as a password, can be only in the fields of the page. */
export const USER_PAGE_OPTIONS = { ...PAGE_OPTIONS, enableFindWidget: true, retainContextWhenHidden: true };

/** What a page starts with: the user as CPQ has it now. */
export interface OpenedUser {
  place: UsersPlace;
  selected: SelectedEnvironment;
  user: UserForChange;
}

export interface UserPageParts {
  service: EnvironmentService;
  selected: SelectedEnvironment;
  panel: vscode.WebviewPanel;
  /** The whole page. Drawing it again empties its fields. */
  html: (frame: { place: EnvironmentPlace; nonce: string; cspSource: string }) => string;
  /** Sends the parts of the page that can change. */
  draw: () => Promise<void>;
  /** From `onPage`. */
  receive: (message: PageMessage) => unknown;
  /** What else the page follows; it ends with the window. */
  listeners: readonly vscode.Disposable[];
  /** The change is done, and the page only stays for what it shows: it is never drawn from the start, or closed, by a setting. */
  isFinished?: () => boolean;
}

/** One user in one environment. */
export const userPageKey = ({ customer, environment }: UsersPlace, id: UserId): string => `${environmentKey(customer, environment)} ${userKey(id)}`;

export class UserPageWindow {
  readonly panel: vscode.WebviewPanel;
  /** The place that the band shows. */
  shownPlace: EnvironmentPlace;
  /** A change is asked about or sent. */
  isBusy = false;
  isClosed = false;
  private readonly parts: UserPageParts;

  constructor(parts: UserPageParts) {
    const { panel, selected, listeners } = parts;
    this.parts = parts;
    this.panel = panel;
    this.shownPlace = placeFor(selected.customer, selected.environment);
    const all = [
      ...listeners,
      onDidChangeAccess(() => void parts.draw()),
      vscode.workspace.onDidChangeConfiguration((event) => void (event.affectsConfiguration("argano") && this.followSettings())),
    ];
    panel.onDidDispose(() => {
      this.isClosed = true;
      for (const listener of all) listener.dispose();
    });
    panel.webview.onDidReceiveMessage(parts.receive);
    this.render();
  }

  get isFinished(): boolean {
    return this.parts.isFinished?.() === true;
  }

  setTitle(title: string): void {
    if (!this.isClosed) this.panel.title = title;
  }

  async post(message: object): Promise<void> {
    if (!this.isClosed) await this.panel.webview.postMessage(message);
  }

  /** Shows the page as busy while `run` asks and sends. A change of the settings meanwhile is followed afterwards. */
  async whileBusy(run: () => Promise<void>): Promise<void> {
    this.isBusy = true;
    try {
      await this.parts.draw();
      await run();
    } finally {
      this.isBusy = false;
      if (!this.isClosed) this.followSettings();
    }
  }

  private render(): void {
    const { webview } = this.panel;
    webview.html = this.parts.html({ place: this.shownPlace, nonce: randomBytes(16).toString("hex"), cspSource: webview.cspSource });
  }

  /** Drawing the whole page again waits while a change is sent: the page would forget that it is busy, and lose a password. */
  private followSettings(): void {
    const { service, selected, draw } = this.parts;
    if (this.isFinished) return void draw();
    const now = service.findEnvironment(selected.customer, selected.environment.name);
    // Another address or login: this user is not of that site.
    if (now === null || ownerKey(now) !== ownerKey(selected)) return this.panel.dispose();
    const place = placeFor(now.customer, now.environment);
    if (this.isBusy || samePlace(place, this.shownPlace)) return void draw();
    this.shownPlace = place;
    this.render();
  }
}

/** The open windows of one kind of page: one for each user, beside those that are finished. */
export class OpenUserPages implements vscode.Disposable {
  private readonly deps: ChangeUserDeps;
  private readonly action: UserAction;
  private readonly open: (opened: OpenedUser) => UserPageWindow | null;
  private readonly windows = new Map<UserPageWindow, string>();
  private readonly opening = new Set<string>();

  /** `open` makes the page for a user that was read. Null, with a message, when it may not be opened for this user. */
  constructor(deps: ChangeUserDeps, action: UserAction, open: (opened: OpenedUser) => UserPageWindow | null) {
    this.deps = deps;
    this.action = action;
    this.open = open;
  }

  /** Reads the user from CPQ and opens the page, or shows the one that is not finished. False when there is no page. */
  async show(row: UserRowArgument): Promise<boolean> {
    const found = userOfRow(this.deps, row);
    if (found === null) return false;
    const key = userPageKey(found.place, found.user);
    const shown = [...this.windows].find(([window, of]) => of === key && !window.isFinished)?.[0];
    if (shown !== undefined) {
      shown.panel.reveal();
      return true;
    }
    if (this.opening.has(key) || stopForUserChange(this.deps.service, found.place, this.action, "no")) return false;
    this.opening.add(key);
    try {
      const read = await readForPage(this.deps, found);
      const window = read === null ? null : this.open({ place: found.place, ...read });
      if (window === null) return false;
      this.windows.set(window, key);
      window.panel.onDidDispose(() => this.windows.delete(window));
      return true;
    } finally {
      this.opening.delete(key);
    }
  }

  dispose(): void {
    for (const { panel } of [...this.windows.keys()]) panel.dispose();
  }
}
