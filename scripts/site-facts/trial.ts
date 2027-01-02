// Changing one test user with care: who may be changed, the question before each write, sending once, and putting back.
import { fetchAllPages } from "../../src/client/cpq-api.ts";
import type { PaginatedResponse } from "../../src/client/cpq-api.ts";
import type { CpqWriteCall } from "../../src/shared/cpq-calls.ts";
import { isReadOnly } from "../../src/shared/environments.ts";
import type { Environment } from "../../src/shared/environments.ts";
import { fieldName, isObject, itemsOf } from "./privacy.ts";
import type { Json } from "./privacy.ts";
import { groupUsersPath, isOk, outcome, Site, StopError, userPath } from "./site.ts";
import type { Answer, SiteRequest } from "./site.ts";

/**
 * The list of calls has no name for changing users yet, so a write of the list is named: cpqRequest then refuses it on a
 * read-only environment like every other write. The type keeps it a write.
 */
const WRITE_CALL: CpqWriteCall = "forceSave";
export const TEST_TITLE = "BML Workbench test";
const CONFIRM = "SEND";
/** CPQ changes these by itself. */
const MOVING = new Set(["dateModified", "lastLogin", "links"]);
/** Codes and words of Oracle, which may be shown before they are sent. */
const SHOWN_KEYS = new Set(["value", "op", "type"]);

export interface Dialog {
  say: (line: string) => void;
  ask: (question: string) => Promise<string>;
  /** The environment as it is in the settings at this moment. */
  now: () => Environment | undefined;
}

export interface Change {
  title: string;
  method: "PATCH" | "POST" | "PUT";
  /** Below the REST address, and the same with words instead of logins and names. */
  path: string;
  shownPath: string;
  body?: unknown;
  /** What cannot be undone, or reaches a person. */
  warning?: string;
}

/** Something to put back. It is sent at most once. */
export interface Undo {
  what: string;
  change: Change;
  isDone: () => Promise<boolean>;
}

/** Null when the environment may be changed. */
export function refusalOf(env: Environment | undefined, url: string): string | null {
  if (env === undefined || env.url !== url) return "The environment is not in the settings any more, or its address changed.";
  if (env.type !== "non-prod") return "This is not a non-production environment.";
  return isReadOnly(env) ? "This environment is read-only." : null;
}

const plainLogin = (login: string): string => login.trim().toLowerCase().split(/[\\/]/).at(-1) ?? "";
export const isOwnLogin = (env: Environment, login: string): boolean => plainLogin(env.username) !== "" && plainLogin(login) === plainLogin(env.username);

/** Without the links, and not dependent on the order of the fields. */
const entryOf = ({ links: _links, ...item }: Json): string => JSON.stringify(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)));
const comparable = (value: unknown): string => {
  if (value === undefined || value === null || value === "") return "";
  if (isObject(value) && "value" in value) return JSON.stringify(value.value);
  const items = itemsOf(value);
  return items === null ? JSON.stringify(value) : items.length === 0 ? "" : JSON.stringify(items.map(entryOf).sort());
};
export const isSame = (a: unknown, b: unknown): boolean => comparable(a) === comparable(b);
export const changedFields = (before: Json, after: Json): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((field) => !MOVING.has(field) && !isSame(before[field], after[field]));

export class Trial {
  readonly site: Site;
  readonly company: string;
  readonly login: string;
  /** The status that made the test user inactive, when it was found. */
  inactiveStatus: unknown;
  /** As it was read last. */
  user: Json = {};
  private readonly dialog: Dialog;
  /** What is shown instead of a value that was typed. */
  private readonly names: Map<string, string>;
  private readonly pending = new Set<Undo>();
  private readonly left: string[] = [];
  private isLoginRefused = false;

  constructor(env: Environment, password: string, dialog: Dialog, user: { company: string; login: string }, names: Map<string, string>) {
    this.site = new Site(env, password, dialog.say);
    this.dialog = dialog;
    this.company = user.company;
    this.login = user.login;
    this.names = names;
    this.site.personal.learn([...names.keys()]);
  }

  say(line: string): void {
    this.site.say(line);
  }

  get path(): string {
    return userPath(this.company, this.login);
  }

  get shownPath(): string {
    return `/companies/${this.shown(this.company)}/users/<login of the test user>`;
  }

  /** A typed value as words; `_host` is no name. */
  shown(value: string): string {
    return value === "_host" ? value : (this.names.get(value) ?? `<text, ${value.length} characters>`);
  }

  /** What will be sent, with words instead of every value that could be personal. */
  private shownBody(value: unknown, key = ""): unknown {
    if (Array.isArray(value)) return value.map((item) => this.shownBody(item, key));
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, this.shownBody(item, name)]));
    if (typeof value !== "string" || value === "" || value === "/" || value.startsWith(TEST_TITLE)) return value;
    const slash = key === "path" && value.startsWith("/") ? "/" : "";
    const known = this.names.get(value.slice(slash.length));
    return known !== undefined ? slash + known : SHOWN_KEYS.has(key) ? value : this.shown(value);
  }

  private stopWhenRefused(): void {
    const reason = refusalOf(this.site.env, this.site.env.url) ?? refusalOf(this.dialog.now(), this.site.env.url);
    if (reason !== null) throw new StopError(`${reason} Nothing more is sent.`);
  }

  async askFact(question: string): Promise<void> {
    const typed = (await this.dialog.ask(`${question} (y, n, or Enter when you do not know): `)).trim().toLowerCase();
    this.say(`- ${question} ${typed === "y" ? "yes" : typed === "n" ? "no" : "not known"}`);
  }

  askExactly(question: string): Promise<string> {
    return this.dialog.ask(question);
  }

  /** Shows the change, asks, and sends it once. Null when the person skipped it. */
  async send({ title, method, path, shownPath, body, warning }: Change, isUndo = false): Promise<Answer | null> {
    this.stopWhenRefused();
    this.say(`\n${title}\n  This will be sent once:\n    ${method} ${shownPath}${body === undefined ? "\n    (no body)" : `\n    ${JSON.stringify(this.shownBody(body))}`}`);
    if (warning !== undefined) this.say(`  NOTE: ${warning}`);
    const typed = await this.dialog.ask(`  Type ${CONFIRM} to ${isUndo ? "put back the old value" : "send it"}, or press Enter to skip: `);
    if (typed.trim() !== CONFIRM) {
      this.say("- skipped, nothing was sent");
      return null;
    }
    this.stopWhenRefused();
    const request: SiteRequest = { call: WRITE_CALL, method, path, body };
    const answer = await this.site.send(request);
    this.say(`- ${outcome(answer)}`);
    if (answer.status === 0) this.say("- CPQ may have done it all the same. It is not sent again; the user is read to see what is true.");
    if (answer.status === 401) {
      this.isLoginRefused = true;
      throw new StopError("CPQ refused the login (HTTP 401). Nothing more is sent.");
    }
    return answer;
  }

  /** Reads one user with groups and access permissions when CPQ gives them. */
  async readUser(path = this.path): Promise<Json | null> {
    const expanded = await this.site.get(`${path}?expand=groups,accessPermissions`);
    const answer = isOk(expanded) || expanded.status === 404 ? expanded : await this.site.get(path);
    return isOk(answer) && isObject(answer.body) ? answer.body : null;
  }

  /** Reads the test user again, and returns the fields that are not as they were. */
  async readAgain(): Promise<string[]> {
    const after = await this.readUser();
    if (after === null) throw new StopError("The user could not be read after the change, so the other steps are not tried. Look at the test user in CPQ.");
    const changed = changedFields(this.user, after);
    this.user = after;
    return changed;
  }

  /** The logins in a group, or null when they cannot be read. */
  async membersOf(company: string, group: string): Promise<Set<string> | null> {
    try {
      const items = await fetchAllPages(async (offset, limit) => {
        const answer = await this.site.get(`${groupUsersPath(company, group)}?limit=${limit}&offset=${offset}`);
        if (!isOk(answer) || itemsOf(answer.body) === null) throw new Error("This page is not a list.");
        return answer.body as PaginatedResponse<Json>;
      });
      return new Set(items.map(({ login }) => String(login)));
    } catch (error) {
      if (error instanceof StopError) throw error;
      return null;
    }
  }

  /** Call it before the change is sent, so that a lost answer does not lose what must be put back. */
  remember(undo: Undo): void {
    this.pending.add(undo);
  }

  forget(undo: Undo): void {
    this.pending.delete(undo);
  }

  isPending(undo: Undo): boolean {
    return this.pending.has(undo);
  }

  /** The change is not there now. After a lost answer it can still come, so that is named at the end. */
  noChange(undo: Undo, { status }: Answer): void {
    this.pending.delete(undo);
    if (status === 0) this.left.push(`${undo.what}: no answer came, so CPQ can still change it`);
  }

  fieldNames(fields: readonly string[]): string {
    return fields.map((field) => fieldName(field, this.site.personal)).join(", ") || "none";
  }

  /** For something that only a person can put back, in CPQ. */
  leave(what: string): void {
    this.left.push(what);
  }

  async offerUndo(undo: Undo): Promise<void> {
    const answer = await this.send({ ...undo.change, title: `Put back: ${undo.what}` }, true);
    if (answer === null) return;
    this.pending.delete(undo);
    const isDone = await undo.isDone().catch(() => false);
    this.say(`- put back: ${isDone ? "yes" : "NO"}`);
    if (!isDone) this.left.push(undo.what);
  }

  /** What was not put back is offered once more, then named. */
  async finish(): Promise<void> {
    this.say("\n## At the end\n");
    try {
      if (!this.isLoginRefused) for (const undo of [...this.pending]) await this.offerUndo(undo);
    } catch (error) {
      if (!(error instanceof StopError)) throw error;
      this.say(`Stopped: ${error.message}`);
    }
    const open = [...this.left, ...[...this.pending].map(({ what }) => what)];
    if (open.length === 0) return this.say("Everything that was changed is put back.");
    this.say("Not put back, or not certain. Look at it in CPQ:");
    open.forEach((what) => this.say(`- ${what}`));
  }
}
