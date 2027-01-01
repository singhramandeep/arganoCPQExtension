// Where the rest of the extension asks whether the administrator allows something. access-guard.ts answers. Without an
// access service there is no gate, and everything is allowed. Without VS Code, because cpq-api.ts uses it.

import { refusalForAssistant, type AccessRefusal } from "../shared/access.ts";
import type { ActionNotes } from "../shared/activity.ts";
import type { PermissionId } from "../shared/service-contract.ts";

export interface AccessQuestion {
  needs: readonly PermissionId[];
  /** What happens on the CPQ site; missing when CPQ is not asked. */
  does?: "read" | "write";
  /** The address of the site, when it is known. */
  url?: string;
}

export interface AccessGate {
  refusalOf(question: AccessQuestion): AccessRefusal | null;
  /** The address of the site that an action is about. */
  siteOf(notes: ActionNotes): string | undefined;
  tell(refusal: AccessRefusal): void;
  /** Gets the access of this moment. Never throws: without an answer the last access stays. */
  askNow(): Promise<void>;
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
