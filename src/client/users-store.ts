// The CPQ users and groups of each environment: personal data. This module alone reads and writes `<environment>/users-and-groups/`,
// where the first file is a `.gitignore` for the folder itself. Production stays in memory until VS Code closes, unless the user
// ticked **Keep production users on this computer**. No log line here has a name, login or email.

import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as vscode from "vscode";
import { formatChangeHistory, keptChanges, parseChangeHistory, withChange } from "../shared/change-history.ts";
import type { DatedChange } from "../shared/change-history.ts";
import { isSameSite, parseUsersAndGroups } from "../shared/cpq-users.ts";
import type { UsersAndGroups } from "../shared/cpq-users.ts";
import { environmentKey } from "../shared/environments.ts";
import type { EnvironmentPlace } from "../shared/environments.ts";
import { USERS_FOLDER } from "../shared/pathing.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import type { State } from "./steady-state.ts";
import { forgetChoice } from "./users-choices.ts";
import { writeWhole } from "./write-whole.ts";

const IGNORE_FILE = ".gitignore";
/** Everything in the folder, this file too. */
const IGNORE_ALL = "*\n";
const USERS_FILE = "users-and-groups.json";
const CHANGES_FILE = "changes.json";
/** The environments whose production users the user wants on this computer. */
const KEEP_PRODUCTION_KEY = "argano.bml.keepProductionUsers";

/** Names only: the type is always read from the settings, because it can change while a fetch runs. */
export type UsersPlace = Pick<EnvironmentPlace, "customer" | "environment">;

export interface UsersStoreDeps<Summary> {
  service: Pick<EnvironmentService, "customers" | "environmentFolder" | "existingFolders" | "findEnvironment" | "folderOrNew" | "labelOf">;
  /** From `steadyState`. */
  state: State;
  output: vscode.OutputChannel;
  /** A summary of changes as it was stored; null when it cannot be read. */
  readSummary: (raw: unknown) => Summary | null;
}

interface Held<Summary> {
  data: UsersAndGroups | null;
  changes: DatedChange<Summary>[];
}

const keyOf = ({ customer, environment }: UsersPlace): string => environmentKey(customer, environment);
const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? "unknown error";

/** The environments with the tick, as `environmentKey`. */
function productionTicks(state: State): string[] {
  const stored = state.get<unknown>(KEEP_PRODUCTION_KEY);
  return Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];
}

/** The tick **Keep production users on this computer**. Only the store changes it. */
export const keepsProductionUsers = (state: State, place: UsersPlace): boolean => productionTicks(state).includes(keyOf(place));

/** What is returned is shared: never change it, give `update` a new object. */
export class UsersStore<Summary = unknown> implements vscode.Disposable {
  private readonly deps: UsersStoreDeps<Summary>;
  private readonly emitter = new vscode.EventEmitter<void>();
  /** Production without the tick. */
  private readonly memory = new Map<string, Held<Summary>>();
  /** What was read from each file, until the file changes. */
  private readonly files = new Map<string, { stamp: string; value: unknown }>();
  /** One change after the other, so that a delete is never followed by a write that was asked for before it. */
  private queue: Promise<unknown> = Promise.resolve();
  readonly onDidChange = this.emitter.event;

  constructor(deps: UsersStoreDeps<Summary>) {
    this.deps = deps;
  }

  /** Null before the first fetch, and when the file is damaged. */
  dataOf(place: UsersPlace): UsersAndGroups | null {
    const held = this.memory.get(keyOf(place));
    if (held !== undefined) return held.data;
    const folder = this.isOnDisk(place) ? this.folderOf(place) : null;
    return folder === null ? null : this.readUsers(folder);
  }

  /** Newest first. */
  changesOf(place: UsersPlace): DatedChange<Summary>[] {
    const held = this.memory.get(keyOf(place));
    const folder = held === undefined && this.isOnDisk(place) ? this.folderOf(place) : null;
    return keptChanges(held?.changes ?? (folder === null ? null : this.readChanges(folder)) ?? [], Date.now());
  }

  /** A complete fetch. `summary` only when something changed since the one before. */
  save(place: UsersPlace, data: UsersAndGroups, summary?: Summary): Promise<void> {
    return this.replace(place, () => ({ data, summary }));
  }

  /** A complete fetch that needs what is stored at that moment. The changes of another site go with its data. */
  replace(place: UsersPlace, next: (before: UsersAndGroups | null) => { data: UsersAndGroups; summary?: Summary }): Promise<void> {
    return this.change(async () => {
      const before = this.dataOf(place);
      const { data, summary } = next(before);
      const changes = isSameSite(before, data) ? this.changesOf(place) : [];
      await this.put(place, { data, changes: summary === undefined ? changes : withChange(changes, { date: data.fetchedAt, summary }, Date.now()) });
    });
  }

  /**
   * Changes a part, such as the segments of one group. `change` gets what is stored at that moment, and gives null to leave
   * it as it is. `found` gives a summary for the changes, when there is one. Null when nothing was stored.
   */
  update(place: UsersPlace, change: (now: UsersAndGroups) => UsersAndGroups | null, found?: (now: UsersAndGroups) => DatedChange<Summary> | null): Promise<UsersAndGroups | null> {
    return this.change(async () => {
      const now = this.dataOf(place);
      if (now === null) return null;
      const data = change(now);
      if (data === null) return null;
      const summary = found?.(data) ?? null;
      const changes = this.changesOf(place);
      await this.put(place, { data, changes: summary === null ? changes : withChange(changes, summary, Date.now()) });
      return data;
    });
  }

  keepsProduction(place: UsersPlace): boolean {
    return keepsProductionUsers(this.deps.state, place);
  }

  /** The tick of the step. Without it the folder goes at once, and the data stays in memory like that of every production site. */
  setKeepProduction(place: UsersPlace, isKept: boolean): Promise<void> {
    return this.change(async () => {
      const wasKept = this.keepsProduction(place);
      await this.setTick(place, isKept);
      const held = this.memory.get(keyOf(place));
      if (this.isOnDisk(place) && held !== undefined) return this.putOrUntick(place, held, wasKept);
      if (!this.isOnDisk(place)) await this.moveToMemory(place);
      this.emitter.fire();
    });
  }

  /** Is anything stored, in memory or on disk, also when it is damaged? */
  hasData(place: UsersPlace): boolean {
    return this.memory.has(keyOf(place)) || this.hasFiles(place);
  }

  hasFiles(place: UsersPlace): boolean {
    const folder = this.folderOf(place);
    return folder !== null && existsSync(folder);
  }

  /** Deletes data, segments and changes, without the Recycle Bin. */
  remove(place: UsersPlace): Promise<void> {
    return this.change(async () => {
      const folder = this.folderOf(place);
      this.memory.delete(keyOf(place));
      try {
        if (folder !== null) await this.removeFolder(folder);
      } finally {
        this.emitter.fire();
      }
    });
  }

  /** The environment, or its folder, was deleted. Files that are still there stay. */
  forget(place: UsersPlace): Promise<void> {
    return this.change(async () => {
      this.memory.delete(keyOf(place));
      await this.setTick(place, false);
      await forgetChoice(this.deps.state, place);
      this.emitter.fire();
    });
  }

  /** At the start and after a change of the environments: no files of production without the tick, nothing in memory of an environment that is gone, no old changes, always a `.gitignore`. */
  tidy(): Promise<void> {
    return this.change(async () => {
      await this.dropOldTicks().catch((error: unknown) => log(this.deps.output, `The choice to keep production users could not be reset (${codeOf(error)})`));
      this.dropGone();
      for (const { customer, environment } of this.deps.service.existingFolders()) {
        const place = { customer, environment: environment.name };
        if (!this.hasFiles(place)) continue;
        try {
          if (this.isOnDisk(place)) await this.repair(place);
          else await this.moveToMemory(place);
        } catch (error) {
          log(this.deps.output, `The stored users and groups of ${this.labelOf(place)} could not be cleaned up (${codeOf(error)})`);
        }
      }
      this.emitter.fire();
    });
  }

  /** When everything that was asked for until now is done. */
  settled(): Promise<void> {
    return this.change(async () => undefined);
  }

  dispose(): void {
    this.emitter.dispose();
  }

  private labelOf({ customer, environment }: UsersPlace): string {
    return this.deps.service.labelOf(customer, environment);
  }

  /** Another type than non-prod counts as production, as everywhere. */
  private isOnDisk(place: UsersPlace): boolean {
    const found = this.deps.service.findEnvironment(place.customer, place.environment);
    return found?.environment.type === "non-prod" || (found !== null && this.keepsProduction(place));
  }

  private folderOf({ customer, environment }: UsersPlace): string | null {
    const root = this.deps.service.environmentFolder(customer, environment);
    return root === null ? null : join(root, USERS_FOLDER);
  }

  /** Without the files the tick would say something that is not so. */
  private async putOrUntick(place: UsersPlace, held: Held<Summary>, wasKept: boolean): Promise<void> {
    try {
      await this.put(place, held);
    } catch (error) {
      await this.setTick(place, wasKept);
      throw error;
    }
  }

  private async put(place: UsersPlace, held: Held<Summary>): Promise<void> {
    const { service } = this.deps;
    if (service.findEnvironment(place.customer, place.environment) === null) throw new Error(`${this.labelOf(place)} is not in the settings any more.`);
    if (this.isOnDisk(place)) {
      const root = service.folderOrNew(place.customer, place.environment);
      if (root === null) throw new Error("Open a folder in VS Code first. The users and groups are stored in it.");
      await this.write(join(root, USERS_FOLDER), held);
      this.memory.delete(keyOf(place));
    } else this.memory.set(keyOf(place), held);
    this.emitter.fire();
  }

  private async write(folder: string, { data, changes }: Held<Summary>): Promise<void> {
    await this.ignore(folder);
    this.noteDamaged(folder);
    const path = join(folder, CHANGES_FILE);
    const before = existsSync(path) ? readFileSync(path) : null;
    await writeWhole(folder, CHANGES_FILE, formatChangeHistory(changes));
    try {
      await writeWhole(folder, USERS_FILE, JSON.stringify(data));
    } catch (error) {
      // Changes belong to the data they led to.
      if (before === null) await rm(path, { force: true });
      else await writeWhole(folder, CHANGES_FILE, before);
      throw error;
    } finally {
      this.files.clear();
    }
  }

  /** First of all files: when it cannot be written, nothing else may be. */
  private async ignore(folder: string): Promise<void> {
    const path = join(folder, IGNORE_FILE);
    await mkdir(folder, { recursive: true });
    if (existsSync(path) && readFileSync(path, "utf8") === IGNORE_ALL) return;
    await writeFile(path, IGNORE_ALL);
  }

  private noteDamaged(folder: string): void {
    for (const [name, value] of [[USERS_FILE, this.readUsers(folder)], [CHANGES_FILE, this.readChanges(folder)]] as const) {
      if (value === null && existsSync(join(folder, name))) log(this.deps.output, `The damaged file ${join(folder, name)} is replaced`);
    }
  }

  private async repair(place: UsersPlace): Promise<void> {
    const folder = this.folderOf(place);
    if (folder === null) return;
    await this.ignore(folder);
    const stored = this.readChanges(folder);
    const kept = this.changesOf(place);
    if (stored !== null && kept.length < stored.length) await writeWhole(folder, CHANGES_FILE, formatChangeHistory(kept));
  }

  /** For production: this session keeps what it has, and no file stays. */
  private async moveToMemory(place: UsersPlace): Promise<void> {
    const folder = this.folderOf(place);
    if (folder === null || !existsSync(folder)) return;
    const data = this.readUsers(folder);
    if (data !== null && !this.memory.has(keyOf(place))) this.memory.set(keyOf(place), { data, changes: this.readChanges(folder) ?? [] });
    await this.removeFolder(folder);
    log(this.deps.output, `The users and groups of ${this.labelOf(place)} are production data, so their files were deleted`);
  }

  /** The `.gitignore` goes last: when a file is in use and stays, Git must still ignore it. */
  private async removeFolder(folder: string): Promise<void> {
    const options = { recursive: true, force: true, maxRetries: 3, retryDelay: 50 };
    this.files.clear();
    if (!existsSync(folder)) return;
    for (const name of await readdir(folder)) if (name !== IGNORE_FILE) await rm(join(folder, name), options);
    await rm(folder, options);
  }

  private async setTick(place: UsersPlace, isSet: boolean): Promise<void> {
    const ticks = productionTicks(this.deps.state);
    const others = ticks.filter((key) => key !== keyOf(place));
    if (isSet || others.length < ticks.length) await this.deps.state.update(KEEP_PRODUCTION_KEY, isSet ? [...others, keyOf(place)] : others);
  }

  /** The tick of an environment that is not production now must not count when it becomes production again. */
  private async dropOldTicks(): Promise<void> {
    for (const { name, environments } of this.deps.service.customers()) {
      for (const { name: environment, type } of environments) if (type === "non-prod") await this.setTick({ customer: name, environment }, false);
    }
  }

  /** An environment that was taken out of the settings file by hand is never told to `forget`. */
  private dropGone(): void {
    const there = new Set(this.deps.service.customers().flatMap(({ name, environments }) => environments.map((environment) => environmentKey(name, environment.name))));
    for (const key of [...this.memory.keys()]) if (!there.has(key)) this.memory.delete(key);
  }

  private readUsers(folder: string): UsersAndGroups | null {
    return this.read(join(folder, USERS_FILE), parseUsersAndGroups);
  }

  private readChanges(folder: string): DatedChange<Summary>[] | null {
    return this.read(join(folder, CHANGES_FILE), (text) => parseChangeHistory(text, this.deps.readSummary));
  }

  /** Null without a file and for a damaged one. The Explorer asks often, so an unchanged file is read once. */
  private read<T>(path: string, parse: (text: string) => T | null): T | null {
    try {
      const { mtimeMs, size } = statSync(path);
      const stamp = `${mtimeMs} ${size}`;
      const known = this.files.get(path);
      if (known?.stamp === stamp) return known.value as T | null;
      const value = parse(readFileSync(path, "utf8"));
      this.files.set(path, { stamp, value });
      if (value === null) log(this.deps.output, `${path} is damaged, so it is not used`);
      return value;
    } catch (error) {
      if (codeOf(error) !== "ENOENT") log(this.deps.output, `${path} could not be read (${codeOf(error)})`);
      return null;
    }
  }

  private change<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.catch(() => undefined).then(run);
    this.queue = next;
    return next;
  }
}

/** Tidies now and after each change of the environments, such as one that became production. */
export function keepUsersTidy(context: Pick<vscode.ExtensionContext, "subscriptions">, users: Pick<UsersStore, "tidy">, output: vscode.OutputChannel): Promise<void> {
  const tidy = (): Promise<void> => users.tidy().catch((error: unknown) => log(output, "The stored users and groups could not be cleaned up", error));
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("argano.bml.customers")) void tidy();
    }),
  );
  return tidy();
}
