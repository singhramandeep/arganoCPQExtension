// Where BML code names the users and groups of each environment: the one shared result for the Users and Groups page and the
// CPQ Explorer. It is in memory only. A failure is told without a name, because the result is about people.

import { join } from "node:path";
import * as vscode from "vscode";
import type { UsersAndGroups } from "../shared/cpq-users.ts";
import { environmentKey } from "../shared/environments.ts";
import { selectedProcessesOf } from "../shared/selected-processes.ts";
import { COUNT_SERVER_SCRIPTS_SETTING } from "../shared/server-scripts.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { findUserReferences } from "./user-references.ts";
import type { FoundUserReferences } from "./user-references.ts";
import type { UsersPlace, UsersStore } from "./users-store.ts";

export type ReferencesState = { status: "searching" } | { status: "failed" } | { status: "found"; found: FoundUserReferences };

interface Search {
  place: UsersPlace;
  data: UsersAndGroups;
  /** The settings that decide which scripts are searched. */
  settings: string;
  state: ReferencesState;
  done: Promise<void>;
}

export interface ReferenceSearchDeps {
  service: Pick<EnvironmentService, "detect" | "environmentFolder" | "findEnvironment" | "selectedProcessesIn" | "labelOf">;
  users: Pick<UsersStore, "dataOf" | "onDidChange">;
  output: vscode.OutputChannel;
}

export class UserReferenceSearches implements vscode.Disposable {
  private readonly deps: ReferenceSearchDeps;
  private readonly searches = new Map<string, Search>();
  private readonly emitter = new vscode.EventEmitter<UsersPlace>();
  private readonly listeners: vscode.Disposable[];
  /** A search started or ended, or its result was dropped. */
  readonly onDidChange = this.emitter.event;

  constructor(deps: ReferenceSearchDeps) {
    this.deps = deps;
    this.listeners = [
      deps.users.onDidChange(() => this.dropDeleted()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("argano.bml.customers") || event.affectsConfiguration(COUNT_SERVER_SCRIPTS_SETTING)) this.followSettings();
      }),
    ];
  }

  /** Null when nothing was searched yet, or nothing is fetched. */
  stateOf({ customer, environment }: UsersPlace): ReferencesState | null {
    return this.searches.get(environmentKey(customer, environment))?.state ?? null;
  }

  /** Searches the scripts as they are now. A search that runs for the same fetch and settings is not started a second time. Never throws. */
  start(place: UsersPlace): Promise<void> {
    const key = environmentKey(place.customer, place.environment);
    const data = this.deps.users.dataOf(place);
    const running = this.searches.get(key);
    if (data === null) {
      this.drop(key);
      return Promise.resolve();
    }
    const settings = this.settingsOf(place);
    if (running?.data === data && running.settings === settings && running.state.status === "searching") return running.done;
    const search: Search = { place, data, settings, state: { status: "searching" }, done: Promise.resolve() };
    this.searches.set(key, search);
    search.done = this.run(key, search);
    this.emitter.fire(place);
    return search.done;
  }

  /** After a fetch, which names only the folder of its environment. */
  startIn(root: string): Promise<void> {
    const found = this.deps.service.detect(join(root, "any"));
    return found === null ? Promise.resolve() : this.start({ customer: found.customer.name, environment: found.environment.name });
  }

  dispose(): void {
    for (const listener of this.listeners) listener.dispose();
    this.searches.clear();
    this.emitter.dispose();
  }

  private async run(key: string, search: Search): Promise<void> {
    const state = await this.find(search);
    // A newer fetch is searched by now, or the data was deleted.
    if (this.searches.get(key) !== search) return;
    search.state = state;
    this.emitter.fire(search.place);
  }

  private async find({ place, data }: Search): Promise<ReferencesState> {
    const { service, output } = this.deps;
    try {
      const root = service.environmentFolder(place.customer, place.environment);
      // Production in memory can have no folder yet, and then there is no script either.
      if (root === null) return { status: "found", found: { groups: new Map(), users: new Map(), downloaded: 0, serverScripts: "noAllCode" } };
      return { status: "found", found: await findUserReferences(root, data, service) };
    } catch (error) {
      log(output, `The scripts of ${service.labelOf(place.customer, place.environment)} could not be searched for users and groups`, error);
      return { status: "failed" };
    }
  }

  /** Selected processes and the setting for server scripts, as text to compare. */
  private settingsOf({ customer, environment }: UsersPlace): string {
    const selected = selectedProcessesOf(this.deps.service.findEnvironment(customer, environment)?.environment);
    return JSON.stringify([selected === null ? null : [...selected].sort(), vscode.workspace.getConfiguration().get(COUNT_SERVER_SCRIPTS_SETTING) !== false]);
  }

  /** A process that is not selected any more must not stay in a result. */
  private followSettings(): void {
    for (const { place, settings } of [...this.searches.values()]) if (this.settingsOf(place) !== settings) void this.start(place);
  }

  private drop(key: string): void {
    const search = this.searches.get(key);
    if (search === undefined) return;
    this.searches.delete(key);
    this.emitter.fire(search.place);
  }

  private dropDeleted(): void {
    for (const [key, { place }] of [...this.searches]) if (this.deps.users.dataOf(place) === null) this.drop(key);
  }
}
