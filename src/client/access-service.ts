// The access of the person at this computer, and the activity that goes to the access service. Starting VS Code never waits
// for it, and without an answer the work continues with the last access that arrived.

import { homedir, hostname, release, userInfo, version as osName } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { detectIde } from "../shared/ai-knowledge.ts";
import { EventQueue } from "../shared/event-queue.ts";
import { SERVICE_ADDRESS, type ServiceAddress } from "../shared/service-address.ts";
import { CONTRACT_VERSION, EDITORS, type AccessSnapshot, type ActivityEvent, type EditorId, type GenerationLimits, type MyActivityResponse } from "../shared/service-contract.ts";
import { AccessFolder, type PersonDetails, type SavedAccess } from "./access-folder.ts";
import { accessChanged, checkAccessWith } from "./access-gate.ts";
import { AccessGuard } from "./access-guard.ts";
import { AccessMessages } from "./access-messages.ts";
import { recordActivityWith } from "./action-scope.ts";
import { ActivityRecorder } from "./activity-recorder.ts";
import { endAssistantWrites } from "./assistant-writes.ts";
import { authorName } from "./author.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { showInputBox } from "./dialogs.ts";
import { log } from "./files.ts";
import { followScripts, LineRecorder } from "./line-recorder.ts";
import { recordScriptsWith } from "./script-writes.ts";
import { serviceApi, ServiceError, type ServiceApi } from "./service-api.ts";

const SYNC_EVERY_MS = 60_000;
/** Changing between windows must not send a call each time. */
const FOCUS_GAP_MS = 10_000;
const SAVE_AFTER_MS = 2_000;
/** Save and Deploy wait for this, so it is short. */
const ASK_NOW_MS = 5_000;
/** VS Code gives an extension only a few seconds when a window closes. */
const LAST_CALL_MS = 2_000;
const MAX_CALLS = 20;
const MAX_SHORT = 100;

export interface ComputerDetails {
  machineName: string;
  windowsUser: string;
  editor: EditorId;
  extensionVersion: string;
  osVersion: string;
}

export interface AccessServiceDeps {
  api: ServiceApi;
  folder: AccessFolder;
  computer: () => ComputerDetails;
  now: () => number;
  /** A problem with the service or the files. It is never shown, because the work goes on. */
  report: (message: string, error: unknown) => void;
}

export class AccessService implements vscode.Disposable {
  private readonly deps: AccessServiceDeps;
  private readonly queue = new EventQueue();
  private readonly changed = new vscode.EventEmitter<SavedAccess>();
  private saved: SavedAccess;
  private running: Promise<void> | undefined;
  private saveTimer: NodeJS.Timeout | undefined;
  private lastSyncAt = Number.NEGATIVE_INFINITY;
  private hasFailed = false;
  private asked = 0;
  /** The question whose answer is used now. */
  private answered = 0;
  /** Generations whose question got no answer: the service can have counted them all the same. */
  private readonly unsure = new Set<string>();
  private isClosed = false;

  /** Runs first when the window closes, for activity that is still being added up. */
  beforeClose: (() => void) | undefined;

  /** After an access that differs from the last one. */
  readonly onDidChange = this.changed.event;

  constructor(deps: AccessServiceDeps) {
    this.deps = deps;
    const now = deps.now();
    this.saved = { firstStartAt: new Date(now).toISOString(), lastContactAt: null, access: null };
    this.attempt("The saved access could not be read", () => (this.saved = deps.folder.access(now)));
  }

  get current(): SavedAccess {
    return this.saved;
  }

  record(event: ActivityEvent): void {
    if (!this.queue.add(event)) this.deps.report("An activity was not recorded", new Error(`${event.type} does not fit the contract`));
    this.saveTimer ??= setTimeout(() => this.saveWaiting(), SAVE_AFTER_MS);
  }

  /** Each minute. A window that nobody uses asks only when it has something to send, or had no contact yet. */
  async tick(isFocused: boolean): Promise<void> {
    this.attempt("The waiting activity could not be read", () => {
      this.deps.folder.touchWaiting(this.deps.now());
      this.deps.folder.takeLeftBehind(this.deps.now(), (text) => {
        this.queue.addText(text, this.deps.now());
        this.saveWaiting();
      });
    });
    if (isFocused || this.queue.size > 0 || this.saved.access === null) await this.sync();
  }

  async focused(): Promise<void> {
    if (this.deps.now() - this.lastSyncAt >= FOCUS_GAP_MS) await this.sync();
  }

  /** Never throws. A call that runs already is used. */
  sync(): Promise<void> {
    this.running ??= this.exchange(MAX_CALLS).finally(() => (this.running = undefined));
    return this.running;
  }

  /** Just before a change on CPQ: gets the access of this moment. Never throws, and without an answer the last access stays. */
  async askNow(): Promise<void> {
    if (this.saved.access === null) return;
    const question = (this.asked += 1);
    try {
      const { access } = await this.deps.api.checkWrite({ contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey() }, ASK_NOW_MS);
      this.arrived(access, question);
    } catch (error) {
      this.deps.report("The access could not be checked before a change; the last access is used", error);
    }
  }

  /**
   * Counts a generation before the work, so that two windows cannot take the last one. False only when the limit is reached:
   * without an answer the work goes on, and the generation is counted at the next contact.
   */
  async takeGeneration(id: string): Promise<boolean> {
    if (this.saved.access !== null) {
      try {
        const { taken, limits } = await this.deps.api.takeGeneration({ contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey(), generationId: id, alreadyDone: false }, ASK_NOW_MS);
        this.counted(limits);
        return taken;
      } catch (error) {
        // The answer can be lost after the service counted it.
        this.unsure.add(id);
        this.deps.report("A generation could not be counted now; it is counted later", error);
      }
    }
    this.attempt("A generation could not be kept for later", () => this.deps.folder.changeGenerations((ids) => [...ids, id]));
    return true;
  }

  async returnGeneration(id: string): Promise<void> {
    let isWaiting = false;
    this.attempt("A generation that waits could not be removed", () =>
      this.deps.folder.changeGenerations((ids) => {
        isWaiting = ids.includes(id);
        return ids.filter((other) => other !== id);
      }),
    );
    if ((isWaiting && !this.unsure.delete(id)) || this.saved.access === null) return;
    try {
      const { limits } = await this.deps.api.returnGeneration({ contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey(), generationId: id }, ASK_NOW_MS);
      this.counted(limits);
    } catch (error) {
      this.deps.report("A generation without an answer could not be given back", error);
    }
  }

  /** What the service recorded about this person. Throws when it gives no answer. */
  myActivity(from: Date, to: Date): Promise<MyActivityResponse> {
    return this.deps.api.myActivity({ contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey(), from: from.toISOString(), to: to.toISOString() });
  }

  /** The window closes: what cannot be sent now is sent by the next one. */
  async close(): Promise<void> {
    if (this.isClosed) return;
    this.isClosed = true;
    this.attempt("The last activity could not be recorded", () => this.beforeClose?.());
    this.saveWaiting();
    if (this.running === undefined && this.queue.size > 0 && this.saved.access !== null) await this.exchange(1, LAST_CALL_MS);
  }

  dispose(): void {
    clearTimeout(this.saveTimer);
    this.changed.dispose();
  }

  private async exchange(calls: number, timeLimitMs?: number): Promise<void> {
    this.lastSyncAt = this.deps.now();
    try {
      if (this.saved.access === null) await this.register();
      for (let call = 0; call < calls; call += 1) {
        await this.send(timeLimitMs);
        if (this.queue.size === 0) break;
      }
      await this.sendGenerations();
      this.hasFailed = false;
    } catch (error) {
      // Once, not each minute of a day without a network.
      if (!this.hasFailed) this.deps.report("The access service could not be reached; the last access stays", error);
      this.hasFailed = true;
    }
    this.saveWaiting();
  }

  /** Work that was done without the service. The service counts each ID once, also when two windows send it. */
  private async sendGenerations(): Promise<void> {
    for (const id of this.deps.folder.generations()) {
      const { limits } = await this.deps.api.takeGeneration({ contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey(), generationId: id, alreadyDone: true });
      this.unsure.delete(id);
      this.deps.folder.changeGenerations((ids) => ids.filter((other) => other !== id));
      this.counted(limits);
    }
  }

  private counted(limits: GenerationLimits): void {
    if (this.saved.access === null) return;
    this.saved = { ...this.saved, access: { ...this.saved.access, limits }, lastContactAt: new Date(this.deps.now()).toISOString() };
    this.attempt("The access could not be saved", () => this.deps.folder.saveAccess(this.saved));
    if (!this.isClosed) this.changed.fire(this.saved);
  }

  private async register(): Promise<void> {
    const question = (this.asked += 1);
    const { access } = await this.deps.api.register(this.details());
    this.arrived(access, question);
  }

  private async send(timeLimitMs: number | undefined): Promise<void> {
    const events = this.queue.batch(this.deps.now());
    const droppedEvents = this.queue.dropped;
    let question = (this.asked += 1);
    const request = () => ({ ...this.details(), droppedEvents, knownRevision: this.saved.access?.revision ?? null, seenMessages: this.seenMessages(), events });
    try {
      const answer = await this.deps.api.sync(request(), timeLimitMs).catch(async (error: unknown) => {
        if (!(error instanceof ServiceError) || error.code !== "unknown_computer") throw error;
        await this.register();
        question = this.asked += 1;
        return this.deps.api.sync(request(), timeLimitMs);
      });
      this.queue.sent(events, answer.refusedEvents, droppedEvents);
      this.arrived(answer.access ?? this.saved.access, question);
    } catch (error) {
      if (error instanceof ServiceError && error.code === "invalid_request") this.queue.refusedWhole(events);
      throw error;
    }
  }

  /** What was seen here and the service does not know yet. */
  private seenMessages(): string[] {
    let seen: string[] = [];
    this.attempt("The messages that were seen could not be read", () => (seen = this.deps.folder.seenMessages()));
    return (this.saved.access?.messages ?? []).filter((message) => !message.seen && seen.includes(message.id)).map(({ id }) => id);
  }

  private details() {
    const { name, email } = this.deps.folder.person();
    return { contract: CONTRACT_VERSION, computerKey: this.deps.folder.computerKey(), name, email, ...this.deps.computer() };
  }

  /** Two questions can be open at once. An answer to the older one never replaces a newer access. */
  private arrived(access: AccessSnapshot | null, question: number): void {
    if (question < this.answered) return;
    this.answered = question;
    const isOther = access?.revision !== this.saved.access?.revision;
    this.saved = { ...this.saved, access, lastContactAt: new Date(this.deps.now()).toISOString() };
    this.attempt("The access could not be saved", () => this.deps.folder.saveAccess(this.saved));
    if (isOther && !this.isClosed) this.changed.fire(this.saved);
  }

  private saveWaiting(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const isEmpty = this.queue.size === 0 && this.queue.dropped === 0;
    this.attempt("The waiting activity could not be saved", () => this.deps.folder.saveWaiting(isEmpty ? null : this.queue.toText()));
  }

  private attempt(message: string, run: () => unknown): void {
    try {
      run();
    } catch (error) {
      this.deps.report(message, error);
    }
  }
}

/** Asked once on a computer. Closing it is an answer too: it never comes back by itself. */
export async function askForPerson(folder: AccessFolder): Promise<void> {
  if (!folder.claimQuestion()) return;
  const ask = (prompt: string, value: string, max: number, problemOf: (text: string) => string | undefined) =>
    showInputBox({
      title: "Oracle CPQ BML Workbench",
      prompt,
      value,
      ignoreFocusOut: true,
      validateInput: (text) => (text.trim().length > max ? `Use at most ${max} characters.` : problemOf(text.trim())),
    });
  const name = (await ask("Your name", authorName(), 200, (text) => (text === "" ? "Enter your name." : undefined)))?.trim();
  if (name === undefined) return;
  const person: PersonDetails = { name, email: "" };
  folder.savePerson(person);
  const email = (await ask("Your work email", "", 254, (text) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? undefined : "Enter your work email, for example name@example.com.")))?.trim();
  if (email !== undefined) folder.savePerson({ ...person, email });
}

function editorId(appName: string): EditorId {
  const ide: string = detectIde(appName);
  return EDITORS.find((editor) => editor === ide) ?? "other";
}

const short = (text: string): string => text.trim().slice(0, MAX_SHORT) || "unknown";

function windowsUser(): string {
  try {
    return userInfo().username;
  } catch {
    // An account without an entry in the system.
    return process.env.USERNAME ?? "";
  }
}

/** While the extension is developed or tested, only a service that the developer names is called. */
function setupOf(context: vscode.ExtensionContext): { address: ServiceAddress; folder: string } | undefined {
  if (context.extensionMode !== vscode.ExtensionMode.Production) {
    const { BML_SERVICE_URL: url, BML_SERVICE_KEY: publishableKey, BML_SERVICE_FOLDER: folder } = process.env;
    return url === undefined || publishableKey === undefined || folder === undefined ? undefined : { address: { url, publishableKey }, folder };
  }
  return SERVICE_ADDRESS === null ? undefined : { address: SERVICE_ADDRESS, folder: join(homedir(), ".argano-bml") };
}

/** What My Access and the CPQ Explorer show. */
export interface AccessParts {
  service: AccessService;
  folder: AccessFolder;
  messages: AccessMessages;
  computer: ComputerDetails;
}

export const hasAccessService = (context: vscode.ExtensionContext): boolean => setupOf(context) !== undefined;

/** Undefined while there is no service: nothing is asked, recorded or refused. */
export function registerAccessService(context: vscode.ExtensionContext, output: vscode.LogOutputChannel, environments: EnvironmentService): AccessParts | undefined {
  const setup = setupOf(context);
  if (setup === undefined) return undefined;
  const folder = new AccessFolder(setup.folder);
  const computer: ComputerDetails = {
    machineName: short(hostname()),
    windowsUser: short(windowsUser()),
    editor: editorId(vscode.env.appName),
    extensionVersion: short(String((context.extension.packageJSON as { version?: string }).version)),
    osVersion: short(`${osName()} ${release()}`),
  };
  const report = (message: string, error: unknown): void => log(output, message, error);
  const service = new AccessService({ api: serviceApi(setup.address), folder, computer: () => computer, now: Date.now, report });
  const source = { version: computer.extensionVersion, editor: computer.editor };
  const record = (event: ActivityEvent): void => service.record(event);
  const activity = new ActivityRecorder({ record, environments, source, used: () => lines.used(), now: Date.now });
  const lines = new LineRecorder({ record, whereIs: (path) => activity.whereIs(path), source, now: Date.now });
  checkAccessWith(new AccessGuard({ access: service, environments, siteOf: (notes) => activity.placeOf(notes)?.url, version: computer.extensionVersion, now: Date.now }));
  recordActivityWith(activity);
  recordScriptsWith(lines);
  service.beforeClose = () => {
    endAssistantWrites();
    lines.tellAll();
  };
  const messages = new AccessMessages({ access: service, folder, now: Date.now, report });
  const tick = (): void => {
    lines.tick();
    void service.tick(vscode.window.state.focused).then(() => messages.refresh());
  };
  const timer = setInterval(tick, SYNC_EVERY_MS);
  context.subscriptions.push(
    service,
    messages,
    service.onDidChange(accessChanged),
    service.onDidChange(() => messages.refresh()),
    { dispose: () => clearInterval(timer) },
    followScripts(lines, (error) => report("The changed lines could not be counted", error)),
    {
      dispose: () => {
        checkAccessWith(null);
        recordActivityWith(null);
        recordScriptsWith(null);
      },
    },
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) void service.focused();
    }),
  );
  tick();
  askForPerson(folder)
    .then(() => service.sync())
    .catch((error: unknown) => report("The name could not be saved", error));
  return { service, folder, messages, computer };
}
