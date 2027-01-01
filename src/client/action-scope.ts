// Runs every command, page action and AI tool that the administrator allows, and tells the recorder how it ended. The code
// below an action adds what it learns with the note functions; outside an action they do nothing. Without VS Code, because
// cpq-api.ts uses it. Recording can never make an action fail or wait.

import { AsyncLocalStorage } from "node:async_hooks";
import { changesSite, type AccessRefusal } from "../shared/access.ts";
import { ActionNotes } from "../shared/activity.ts";
import type { Assistant } from "../shared/assistant-writes.ts";
import { isPageAction, isToolAction, permissionOf, type ActionId } from "../shared/permissions.ts";
import type { PermissionId, ReasonCode } from "../shared/service-contract.ts";
import { accessRefusal, siteOfAction, tellRefusal } from "./access-gate.ts";
import { Generation } from "./generations.ts";

interface Scope {
  action: ActionId;
  notes: ActionNotes;
  generation?: Generation;
}

export interface FinishedAction extends Scope {
  startedAt: number;
  endedAt: number;
  thrown: unknown;
}

export interface ActivitySink {
  started(action: ActionId, notes: ActionNotes): void;
  ended(action: FinishedAction): void;
  generated(action: ActionId | "other", model: string): void;
  assisted(assistant: Assistant, generations: number, lines: number): void;
}

const scopes = new AsyncLocalStorage<Scope>();
let sink: ActivitySink | undefined;

/** Null stops it. */
export function recordActivityWith(next: ActivitySink | null): void {
  sink = next ?? undefined;
}

function quietly(run: () => void): void {
  try {
    run();
  } catch {
    // The action counts, not the record of it.
  }
}

const isThenable = (value: unknown): value is PromiseLike<unknown> => typeof (value as { then?: unknown } | null | undefined)?.then === "function";

/**
 * What an action needs from its start to its end. A change on a site is not here: change-check.ts refuses it, after the mode
 * of the environment, and CPQ can still be read after it.
 */
function neededFor(action: ActionId): PermissionId[] {
  const permission = permissionOf(action);
  return permission === null || changesSite(permission) ? [] : [permission];
}

interface RunOptions<T> {
  /** Of the command: the first one can name the script or the environment. */
  args?: readonly unknown[];
  /** The answer when it is not allowed. Without this the user gets a message, and the answer is undefined. */
  refused?: (refusal: AccessRefusal) => T;
  /** It belongs to a generation that is counted already. */
  isCounted?: boolean;
}

export function runAction<T>(action: ActionId, run: () => T, { args = [], refused, isCounted }: RunOptions<T> = {}): T | undefined {
  const scope: Scope = { action, notes: new ActionNotes() };
  const startedAt = Date.now();
  quietly(() => sink?.started(action, scope.notes));
  quietly(() => noteArguments(scope.notes, args));
  const end = (thrown?: unknown): void => quietly(() => sink?.ended({ ...scope, startedAt, endedAt: Date.now(), thrown }));
  const needs = neededFor(action);
  const refusal = needs.length === 0 ? null : accessRefusal({ needs, isCounted, url: siteOfAction(scope.notes) });
  if (refusal !== null) {
    scope.notes.refused(refusal.reason);
    end();
    if (refused !== undefined) return refused(refusal);
    tellRefusal(refusal);
    return undefined;
  }
  return scopes.run(scope, () => {
    let answer: T;
    try {
      answer = run();
    } catch (error) {
      end(error ?? new Error());
      throw error;
    }
    // The caller gets the same promise, so nothing waits for the record.
    if (isThenable(answer)) answer.then(() => end(), (error: unknown) => end(error ?? new Error()));
    else end();
    return answer;
  });
}

/** The messages of a page: those in PAGE_ACTIONS are recorded, the others only change what the page shows. */
export function onPage<M>(page: string, handle: (message: M) => unknown): (message: M) => unknown {
  return (message) => {
    const name = `${page}.${String((message as { type?: unknown } | undefined)?.type)}`;
    return isPageAction(name) ? runAction(name, () => handle(message)) : handle(message);
  };
}

/** A tool that Copilot or Claude Code uses. `refused` is the answer that the assistant gets when it is not allowed. */
export const runTool = <T>(name: string, run: () => T, refused: (refusal: AccessRefusal) => T): T => (isToolAction(name) ? (runAction(name, run, { refused }) as T) : run());

/** The site that the running action is about, when it is known. */
export const siteOfScope = (): string | undefined => {
  const scope = scopes.getStore();
  return scope === undefined ? undefined : siteOfAction(scope.notes);
};

/** The permission that every request of the running action needs. */
export const neededInScope = (): PermissionId[] => {
  const scope = scopes.getStore();
  return scope === undefined ? [] : neededFor(scope.action);
};

/** The site of a script or environment that an action got as its argument. */
export function siteOfArgument(argument: unknown): string | undefined {
  const notes = new ActionNotes();
  noteArguments(notes, [argument]);
  return siteOfAction(notes);
}

const note = (add: (notes: ActionNotes) => void): void => {
  const scope = scopes.getStore();
  if (scope !== undefined) quietly(() => add(scope.notes));
};

/** All questions to a model in one action are one generation, for example the summaries of a download. */
export function generationOfScope(): Generation {
  const scope = scopes.getStore();
  const made = scope?.generation ?? new Generation({ needs: ["aiExtension"], url: siteOfScope() });
  if (scope !== undefined) scope.generation = made;
  return made;
}

export const noteRequest = (url: string): void => note((notes) => notes.asksCpq(url));
export const noteRequestFailed = (reason: ReasonCode): void => note((notes) => notes.requestFailed(reason));
export const noteCancelled = (): void => note((notes) => notes.cancelled());
export const noteRefused = (reason: ReasonCode): void => note((notes) => notes.refused(reason));
export const noteFailed = (reason?: ReasonCode): void => note((notes) => notes.failed(reason));
export const noteScript = (path: string): void => note((notes) => (notes.path = path));
export const noteGeneration = (model: string): void => quietly(() => sink?.generated(scopes.getStore()?.action ?? "other", model));

/** One tool of an assistant that wrote scripts. `generations` is 1 for the first one of a request. */
export const noteAssistant = (assistant: Assistant, generations: number, lines: number): void => quietly(() => sink?.assisted(assistant, generations, lines));

/** What the first argument says: a script as a path, a file of VS Code or a row, and the environment of a row. */
function noteArguments(notes: ActionNotes, [first]: readonly unknown[]): void {
  const row = (typeof first === "object" && first !== null ? first : {}) as Partial<Record<"fsPath" | "path" | "customer" | "customerName" | "environment" | "environmentName", unknown>>;
  const script = [first, row.fsPath, row.path].find((value): value is string => typeof value === "string" && /\.bml$/i.test(value));
  const customer = row.customerName ?? row.customer;
  const environment = row.environmentName ?? (row.environment as { name?: unknown } | undefined)?.name ?? row.environment;
  if (script !== undefined) notes.path = script;
  if (typeof customer === "string" && typeof environment === "string") notes.named = { customer, environment };
}
