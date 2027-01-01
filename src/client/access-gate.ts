// Where the rest of the extension asks whether the administrator allows something. access-guard.ts answers. Without an
// access service there is no gate, and everything is allowed. Without VS Code, because cpq-api.ts uses it.

import { LIMIT_REACHED, refusalForAssistant, type AccessRefusal } from "../shared/access.ts";
import type { ActionNotes } from "../shared/activity.ts";
import type { PermissionId } from "../shared/service-contract.ts";

export interface AccessQuestion {
  needs: readonly PermissionId[];
  /** What happens on the CPQ site; missing when CPQ is not asked. */
  does?: "read" | "write";
  /** The address of the site, when it is known. */
  url?: string;
  /** The work belongs to a generation that is counted already. */
  isCounted?: boolean;
}

export interface AccessGate {
  refusalOf(question: AccessQuestion): AccessRefusal | null;
  /** The address of the site that an action is about. */
  siteOf(notes: ActionNotes): string | undefined;
  tell(refusal: AccessRefusal): void;
  /** Gets the access of this moment. Never throws: without an answer the last access stays. */
  askNow(): Promise<void>;
  /** Counts one generation before the work. False only when the limit is reached; without an answer the work goes on and is counted later. */
  takeGeneration(id: string): Promise<boolean>;
  /** There was no answer, so it does not count. Never throws. */
  returnGeneration(id: string): Promise<void>;
}

let gate: AccessGate | undefined;
const listeners = new Set<() => void>();

/** Null allows everything again. */
export function checkAccessWith(next: AccessGate | null): void {
  gate = next ?? undefined;
}

/** Not allowed by the administrator, so nothing was sent. */
export class AccessRefusedError extends Error {
  readonly refusal: AccessRefusal;
  constructor(refusal: AccessRefusal) {
    super(refusal.text);
    this.name = "AccessRefusedError";
    this.refusal = refusal;
  }
}

export const accessRefusal = (question: AccessQuestion): AccessRefusal | null => gate?.refusalOf(question) ?? null;
export const siteOfAction = (notes: ActionNotes): string | undefined => gate?.siteOf(notes);
export const tellRefusal = (refusal: AccessRefusal): void => gate?.tell(refusal);
/** Null when it may start. */
export async function takeGeneration(id: string, question: AccessQuestion): Promise<AccessRefusal | null> {
  if (gate === undefined || (await gate.takeGeneration(id))) return null;
  return gate.refusalOf(question) ?? LIMIT_REACHED;
}
export const returnGeneration = async (id: string): Promise<void> => gate?.returnGeneration(id);

/** What a tool answers to an assistant after an error. */
export const messageForAssistant = (error: unknown): string =>
  error instanceof AccessRefusedError ? refusalForAssistant(error.refusal) : error instanceof Error ? error.message : String(error);

/** For a page that shows why something is not allowed. */
export function onDidChangeAccess(listener: () => void): { dispose: () => void } {
  listeners.add(listener);
  return { dispose: () => listeners.delete(listener) };
}
export const accessChanged = (): void => listeners.forEach((listener) => listener());

/** Just before something on a CPQ site changes. Ask `accessRefusal` after it. */
export const askAccessNow = async (): Promise<void> => gate?.askNow();

/** An assistant uses many tools in a row; they share one question. */
const ASSISTANT_GAP_MS = 10_000;
let lastAsked: { at: number; gate: AccessGate; answer: Promise<void> } | undefined;

/**
 * Before an assistant gets an answer. It often works while the window is in the background, and such a window does not
 * ask each minute, so without this a change of the administrator would not count there.
 */
export function askAccessForAssistant(now = Date.now()): Promise<void> {
  if (gate === undefined) return Promise.resolve();
  if (lastAsked?.gate !== gate || now - lastAsked.at >= ASSISTANT_GAP_MS) lastAsked = { at: now, gate, answer: gate.askNow() };
  return lastAsked.answer;
}
