// Reads the access segments of the groups of one environment, for its Users and Groups page: of one group when it is opened or
// refreshed, or of all. One question at a time, and none after CPQ refused the login, so that the login is not locked.
// A log line or a message here never names a group.

import * as vscode from "vscode";
import { groupKey, siteIdOf } from "../shared/cpq-users.ts";
import type { AddressedGroup, CpqGroup, UsersAndGroups } from "../shared/cpq-users.ts";
import { withTook } from "../shared/elapsed.ts";
import { accessChanges, accessCounts, groupsToLoad, withGroupAccess } from "../shared/group-access.ts";
import type { GroupAccess } from "../shared/group-access.ts";
import { totalsLine } from "../shared/user-changes.ts";
import type { UserChanges } from "../shared/user-changes.ts";
import { AccessRefusedError } from "./access-gate.ts";
import { noteFailed, runAction } from "./action-scope.ts";
import { resolvePassword } from "./choose-environment.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { CpqHttpError, fetchGroupSegments } from "./cpq-api.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { withElapsed } from "./progress.ts";
import type { UsersPlace, UsersStore } from "./users-store.ts";

export interface GroupAccessDeps {
  service: EnvironmentService;
  users: UsersStore<UserChanges>;
  output: vscode.OutputChannel;
}

/** What the page shows beside the stored access. */
export interface GroupAccessState {
  /** The groups that are read now or wait for it, by `groupKey`. */
  reading: ReadonlySet<string>;
  /** Why a group could not be read, by `groupKey`. */
  failures: ReadonlyMap<string, string>;
  isLoadingAll: boolean;
  /** CPQ refused the login, so a group is read only after a click on its button. */
  isRefused: boolean;
}

/** `dropped`: the data is another one by now. `stopped`: it was cancelled, or not asked after another one was refused. */
type Outcome = "read" | "failed" | "refused" | "dropped" | "stopped";

interface Job {
  signal: AbortSignal;
  /** For Load Access of All Groups, which makes one summary: gets the access of before. */
  previous?: Map<string, GroupAccess | null>;
  /** The fetch that Load Access of All Groups started with: its groups say nothing about a newer one. */
  fetchedAt?: string;
}

interface LoadedAll {
  failed: number;
  /** Why it ended before the last group. */
  end: Exclude<Outcome, "read" | "failed"> | null;
  /** What CPQ or the administrator said when it ended with `refused`. */
  why: string;
}

export const OTHER_SITE = "The users and groups come from another address of this environment. Select Fetch Again first.";
/** These say something about the login or the site, so the next group would get the same answer. */
const STOP_STATUSES: ReadonlySet<number> = new Set([401, 407, 429]);

const isAddressed = (group: CpqGroup | undefined): group is CpqGroup & AddressedGroup => group !== undefined && group.company !== null;
const isRefusal = (error: unknown): boolean => error instanceof AccessRefusedError || (error instanceof CpqHttpError && STOP_STATUSES.has(error.status));

/** Without the words of the error, which can have an address. */
function reasonOf(error: unknown): string {
  if (error instanceof AccessRefusedError) return error.refusal.text;
  if (!(error instanceof CpqHttpError)) return "The access could not be read: CPQ did not answer, or not as expected.";
  if (error.status === 401) return "CPQ refused the login (HTTP 401). Check the user name and the password in Manage Customer Environments.";
  if (error.status === 403) return "This CPQ login may not read the access of this group (HTTP 403).";
  return `The access could not be read from CPQ (HTTP ${error.status}).`;
}

export class GroupAccessReader {
  private readonly deps: GroupAccessDeps;
  private readonly place: UsersPlace;
  /** The page is closed, also because its environment is another one now. */
  private readonly closed: AbortSignal;
  private readonly onChange: () => void;
  private readonly running = new Map<string, Promise<Outcome>>();
  private readonly failures = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Goes up when what waits in the queue must not be asked any more. */
  private stops = 0;
  private isRefused = false;
  private isLoadingAll = false;

  constructor(deps: GroupAccessDeps, place: UsersPlace, closed: AbortSignal, onChange: () => void) {
    this.deps = deps;
    this.place = place;
    this.closed = closed;
    this.onChange = onChange;
  }

  state(): GroupAccessState {
    return { reading: new Set(this.running.keys()), failures: this.failures, isLoadingAll: this.isLoadingAll, isRefused: this.isRefused };
  }

  /** The user opened a group: its access is read the first time only. */
  opened(key: string): void {
    const group = this.groupOf(this.deps.users.dataOf(this.place), key);
    if (!isAddressed(group) || group.access !== null || this.isRefused || this.failures.has(key) || this.running.has(key)) return;
    void runAction("users.readAccess", () => this.enqueue(key, { signal: this.closed }));
  }

  /** The user asked for one group. */
  async read(key: string): Promise<void> {
    this.isRefused = false;
    await this.enqueue(key, { signal: this.closed });
  }

  /** A new fetch: what failed before says nothing about it. */
  forgetFailures(): void {
    this.failures.clear();
    this.isRefused = false;
  }

  async loadAll(): Promise<void> {
    const data = this.deps.users.dataOf(this.place);
    const selected = this.selected();
    if (this.isLoadingAll || data === null || selected === null) return;
    if (this.isOtherSite(data, selected)) return void showErrorMessage(OTHER_SITE);
    const startedAt = Date.now();
    const previous = new Map<string, GroupAccess | null>();
    this.isRefused = false;
    this.isLoadingAll = true;
    this.onChange();
    try {
      const result = await this.readEach(groupsToLoad(data), { previous, fetchedAt: data.fetchedAt });
      this.tell(result, await this.saveChanges(previous, data.fetchedAt), startedAt);
    } finally {
      this.isLoadingAll = false;
      this.onChange();
    }
  }

  private readEach(keys: readonly string[], of: Pick<Job, "previous" | "fetchedAt">): Thenable<LoadedAll> {
    const cancelled = new AbortController();
    const signal = AbortSignal.any([cancelled.signal, this.closed]);
    return withElapsed({ location: vscode.ProgressLocation.Notification, title: "Loading the access of all groups...", cancellable: true }, async (progress, token) => {
      token.onCancellationRequested(() => cancelled.abort());
      let failed = 0;
      for (const [index, key] of keys.entries()) {
        progress.report({ message: `Group ${index + 1} of ${keys.length}${failed === 0 ? "" : `, ${failed} failed`}`, increment: 100 / keys.length });
        const outcome = signal.aborted ? "stopped" : await this.enqueue(key, { signal, ...of });
        if (outcome === "failed") failed += 1;
        else if (outcome !== "read") return { failed, end: outcome, why: this.failures.get(key) ?? "" };
      }
      return { failed, end: null, why: "" };
    });
  }

  private groupOf(data: UsersAndGroups | null, key: string): CpqGroup | undefined {
    return data?.groups.find((group) => groupKey(group) === key);
  }

  private selected(): SelectedEnvironment | null {
    return this.deps.service.findEnvironment(this.place.customer, this.place.environment);
  }

  private label(): string {
    return this.deps.service.labelOf(this.place.customer, this.place.environment);
  }

  private isOtherSite({ site }: UsersAndGroups, { environment }: SelectedEnvironment): boolean {
    return site !== undefined && site !== siteIdOf(environment.url);
  }

  /** Behind the group that is read now. A group that is read or waits already is not asked for a second time. */
  private enqueue(key: string, job: Job): Promise<Outcome> {
    const running = this.running.get(key);
    if (running !== undefined) return running;
    const { stops } = this;
    const reading = this.queue.then(() => (job.signal.aborted || stops !== this.stops ? "stopped" : this.ask(key, job))).finally(() => {
      this.running.delete(key);
      this.onChange();
    });
    this.queue = reading.catch(() => undefined);
    this.running.set(key, reading);
    this.failures.delete(key);
    this.onChange();
    return reading;
  }

  private async ask(key: string, job: Job): Promise<Outcome> {
    const data = this.deps.users.dataOf(this.place);
    const selected = this.selected();
    const group = this.groupOf(data, key);
    if (data === null || selected === null || !isAddressed(group) || (job.fetchedAt ?? data.fetchedAt) !== data.fetchedAt) return "dropped";
    if (this.isOtherSite(data, selected)) return this.fail(key, OTHER_SITE);
    let access: GroupAccess;
    try {
      const password = await resolvePassword(this.deps.service, selected);
      if (password === null) return this.stopQueue();
      const segments = await fetchGroupSegments(selected.environment, password, group, job.signal);
      access = { readAt: new Date().toISOString(), segments };
    } catch (error) {
      if (job.signal.aborted) return "stopped";
      const status = error instanceof CpqHttpError ? ` (HTTP ${error.status})` : "";
      log(this.deps.output, `The access of a user group of ${this.label()} could not be read${status}`);
      this.fail(key, reasonOf(error));
      if (!isRefusal(error)) return "failed";
      this.isRefused = true;
      this.stopQueue();
      return "refused";
    }
    return this.store(key, data.fetchedAt, access, job);
  }

  private stopQueue(): "stopped" {
    this.stops += 1;
    return "stopped";
  }

  private fail(key: string, text: string): "failed" {
    noteFailed();
    this.failures.set(key, text);
    return "failed";
  }

  /** Only beside the data that the group was read for: not after a new fetch, a delete or another address. */
  private async store(key: string, fetchedAt: string, access: GroupAccess, job: Job): Promise<Outcome> {
    const previous = job.previous ?? new Map<string, GroupAccess | null>();
    try {
      const stored = await this.deps.users.update(
        this.place,
        (now) => {
          if (this.closed.aborted || now.fetchedAt !== fetchedAt) return null;
          previous.set(key, this.groupOf(now, key)?.access ?? null);
          return withGroupAccess(now, key, access);
        },
        (now) => (job.previous === undefined ? accessChanges(now, previous) : null),
      );
      return stored === null ? "dropped" : "read";
    } catch (error) {
      previous.delete(key);
      log(this.deps.output, `The access of a user group of ${this.label()} could not be saved (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`);
      return this.fail(key, "The access was read, but could not be saved on this computer.");
    }
  }

  /** One summary for all groups, and none after a newer fetch. What was read stays, also when this fails. */
  private async saveChanges(previous: ReadonlyMap<string, GroupAccess | null>, fetchedAt: string): Promise<UserChanges | null> {
    const found: { changes: UserChanges | null } = { changes: null };
    try {
      await this.deps.users.update(
        this.place,
        (now) => (this.closed.aborted || now.fetchedAt !== fetchedAt || accessChanges(now, previous) === null ? null : now),
        (now) => {
          const change = accessChanges(now, previous);
          found.changes = change?.summary ?? null;
          return change;
        },
      );
    } catch (error) {
      log(this.deps.output, `The changed access of user groups of ${this.label()} could not be saved (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`);
      return null;
    }
    return found.changes;
  }

  private tell({ failed, end, why }: LoadedAll, changes: UserChanges | null, startedAt: number): void {
    const data = this.deps.users.dataOf(this.place);
    const starts = { stopped: "Loading was cancelled.", dropped: "Loading stopped, because the users and groups were fetched again or deleted.", refused: `Loading stopped. ${why}` };
    const counts = data === null ? null : accessCounts(data);
    const text = [
      end === null ? "" : starts[end],
      counts === null ? "" : `Access is loaded for ${counts.loaded} of ${counts.all} groups of ${this.label()}.`,
      failed === 0 ? "" : `${failed} could not be read.`,
      counts === null || counts.withoutCompany === 0 ? "" : `${counts.withoutCompany} cannot be asked for, because CPQ did not send the company.`,
      changes === null ? "" : `${totalsLine(changes)}: see the Changes tab.`,
    ].filter((sentence) => sentence !== "").join(" ");
    const message = withTook(text, startedAt);
    log(this.deps.output, message);
    if (end === "refused") void showErrorMessage(message);
    else if (failed > 0) void showWarningMessage(message);
    else void vscode.window.showInformationMessage(message);
  }
}
