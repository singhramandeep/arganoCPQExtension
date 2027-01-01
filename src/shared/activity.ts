// How an action ended, and the event about it. An event holds only what service-contract.ts allows: never code, a text
// that the user typed, an error text or a path.

import { randomUUID } from "node:crypto";
import { categoryOf } from "./all-code-tree.ts";
import type { Assistant } from "./assistant-writes.ts";
import { isBmlPath } from "./file-kinds.ts";
import type { LineCounts, LineGroup } from "./line-origin.ts";
import { workspaceScriptOf } from "./open-workspace.ts";
import type { ActionId } from "./permissions.ts";
import { typeLabel, type FoundScriptType } from "./script-types.ts";
import { EVENT_SCRIPT_TYPES, hostOf, parseActivityEvent, type ActionEvent, type ActionResult, type ActiveEvent, type AiEvent, type EditorId, type LinesEvent, type ReasonCode } from "./service-contract.ts";
import { cpqRelativePath } from "./validate.ts";

/** Both are in EVENT_SCRIPT_TYPES. */
const UTIL_LIBRARY = "Util Library";
const COMMERCE_LIBRARY = "Commerce Library";
const MAX_DURATION_MS = 24 * 60 * 60_000;

/** What the code below a command learns while the command runs. */
export class ActionNotes {
  /** The address of the CPQ site that was asked first. */
  url: string | undefined;
  /** The script, as a file on this computer. It is never sent. */
  path: string | undefined;
  /** The environment that the user chose, by its names. */
  named: { customer: string; environment: string } | undefined;
  private refusal: ReasonCode | undefined;
  private problem: ReasonCode | undefined;
  private hasError = false;
  private isCancelled = false;

  /** A question that the user closed earlier did not stop the work, when CPQ is asked after it. */
  asksCpq(url: string): void {
    this.url ??= url;
    this.isCancelled = false;
  }

  /** A request did not succeed. That alone is no failure: some are tried in several ways. */
  requestFailed(reason: ReasonCode): void {
    this.problem = reason;
  }

  cancelled(): void {
    this.isCancelled = true;
  }

  refused(reason: ReasonCode): void {
    this.refusal ??= reason;
  }

  /** The user saw an error. */
  failed(reason?: ReasonCode): void {
    this.hasError = true;
    this.problem = reason ?? this.problem;
  }

  end(thrown?: unknown): { result: ActionResult; reason: ReasonCode | null } {
    if (this.refusal !== undefined) return { result: "refused", reason: this.refusal };
    const isStopped = thrown instanceof Error && (thrown.name === "AbortError" || thrown.name === "Canceled");
    if (this.hasError || (thrown !== undefined && !isStopped)) return { result: "failed", reason: this.problem ?? "other" };
    return { result: isStopped || this.isCancelled ? "cancelled" : "done", reason: null };
  }
}

/** Why a request to CPQ did not succeed. `status` is that of an answer. */
export function requestProblem(error: unknown): ReasonCode {
  const { name, status } = (typeof error === "object" && error !== null ? error : {}) as { name?: unknown; status?: unknown };
  if (name === "TimeoutError") return "timeout";
  if (error instanceof TypeError) return "noConnection";
  if (typeof status !== "number") return "other";
  if (status === 401 || status === 403) return "signInFailed";
  return status === 404 ? "notFound" : "cpqRefused";
}

export interface EventPlace {
  url: string | undefined;
  customer: string | null;
  environment: string | null;
}

export interface EventScript {
  name: string;
  /** As `typeLabel` writes it. */
  type: string | null;
}

export interface EventSource {
  version: string;
  editor: EditorId;
}

export interface EndedAction {
  action: ActionId;
  startedAt: number;
  endedAt: number;
  result: ActionResult;
  reason: ReasonCode | null;
  place: EventPlace | null;
  script: EventScript | null;
}

/** A type of this site that the extension does not know can hold a name of the customer, so it is sent as "Unknown". */
const scriptTypeOf = (type: string | null): string | null => (type === null ? null : EVENT_SCRIPT_TYPES.includes(type) ? type : "Unknown");

/** The fields that say where an event belongs. */
export function whereOf(place: EventPlace | null, script: EventScript | null): Pick<ActionEvent, "host" | "customer" | "environment" | "scriptName" | "scriptType"> {
  return {
    host: hostOf(place?.url),
    customer: place?.customer ?? null,
    environment: place?.environment ?? null,
    scriptName: script?.name ?? null,
    scriptType: script === null ? null : scriptTypeOf(script.type),
  };
}

export function actionEvent(ended: EndedAction, { version, editor }: EventSource): ActionEvent {
  const event: ActionEvent = {
    id: randomUUID(),
    type: "action",
    at: new Date(ended.endedAt).toISOString(),
    action: ended.action,
    ...whereOf(ended.place, ended.script),
    durationMs: Math.min(Math.max(0, Math.round(ended.endedAt - ended.startedAt)), MAX_DURATION_MS),
    result: ended.result,
    reason: ended.reason,
    version,
    editor,
  };
  // A name that the contract does not take must not lose the whole event.
  return parseActivityEvent(event).ok ? event : { ...event, customer: null, environment: null, scriptName: null };
}

/** One answer of a model. `lines` stays 0: the lines that reach a script are in the event about its lines. */
export function aiEvent(tool: ActionId | "other", model: string, at: number, { version, editor }: EventSource): AiEvent {
  const event: AiEvent = { id: randomUUID(), type: "ai", at: new Date(at).toISOString(), tool, model, generations: 1, lines: 0, version, editor };
  return parseActivityEvent(event).ok ? event : { ...event, model: null };
}

/** One use of a tool by an assistant that wrote scripts. The lines are those it added; the event about the script has them too. */
export function assistantEvent(assistant: Assistant, generations: number, lines: number, at: number, { version, editor }: EventSource): AiEvent {
  return { id: randomUUID(), type: "ai", at: new Date(at).toISOString(), tool: assistant, model: null, generations, lines, version, editor };
}

/** The name and type of a script, from its place on disk; null for a file that is no script. `chosen` is the type that the user gave a copy. */
export function scriptOfPath(path: string, chosen: FoundScriptType | null = null): EventScript | null {
  if (!isBmlPath(path)) return null;
  const copy = workspaceScriptOf(path);
  if (copy !== null) {
    const { category, isLibrary, scriptType } = categoryOf(copy.segments, chosen);
    const library = category === "Util" ? UTIL_LIBRARY : COMMERCE_LIBRARY;
    return { name: nameOfFile(copy.segments[copy.segments.length - 1] ?? ""), type: isLibrary ? library : scriptType === null ? null : typeLabel(scriptType) };
  }
  const relative = cpqRelativePath(path);
  const type = relative === null ? null : relative.startsWith("developerTools/") ? UTIL_LIBRARY : COMMERCE_LIBRARY;
  return { name: nameOfFile(path), type };
}

const nameOfFile = (path: string): string => (path.split(/[\\/]/).at(-1) ?? "").replace(/\.bml$/i, "");

export interface ChangedLines {
  /** Start of the hour in which the changes began. */
  hour: number;
  now: number;
  counts: LineCounts;
  created: boolean;
  deleted: boolean;
  place: EventPlace | null;
  script: EventScript;
}

const MAX_LINES = 1_000_000;

/** Null for a script whose name the contract does not take, because the service adds up by name. */
export function linesEvent({ hour, now, counts, created, deleted, place, script }: ChangedLines, { version, editor }: EventSource): LinesEvent | null {
  const added = (group: LineGroup): number => Math.min(counts[group].added, MAX_LINES);
  const removed = (group: LineGroup): number => Math.min(counts[group].deleted, MAX_LINES);
  const event: LinesEvent = {
    id: randomUUID(),
    type: "lines",
    at: new Date(now).toISOString(),
    hour: new Date(hour).toISOString(),
    ...whereOf(place, script),
    scriptName: script.name,
    typedAdded: added("typed"),
    typedDeleted: removed("typed"),
    aiAdded: added("ai"),
    aiDeleted: removed("ai"),
    largeInsertAdded: added("largeInsert"),
    largeInsertDeleted: removed("largeInsert"),
    downloadedAdded: added("downloaded"),
    downloadedDeleted: removed("downloaded"),
    created,
    edited: (["typed", "ai", "largeInsert"] as const).some((group) => counts[group].added + counts[group].deleted > 0),
    deleted,
    version,
    editor,
  };
  if (parseActivityEvent(event).ok) return event;
  const withoutNames = { ...event, customer: null, environment: null };
  return parseActivityEvent(withoutNames).ok ? withoutNames : null;
}

export function activeEvent(minute: number, now: number, { version, editor }: EventSource): ActiveEvent {
  return { id: randomUUID(), type: "active", at: new Date(now).toISOString(), minute: new Date(minute).toISOString(), version, editor };
}
