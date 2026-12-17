// Pure rules for automatic validation on save, and a small serial queue so background
// validations reach the CPQ server one at a time instead of all at once.

import type { EnvironmentType } from "./environments.ts";
import type { FileValidationStatus } from "./validation-state.ts";

export interface AutoValidateInput {
  enabled: boolean;
  /** The file sits inside developerTools/ or commerceAndDocuments/. */
  inCpqLayout: boolean;
  /** The environment found from the folder or `.bmlenv.json`; null when unknown. Background runs never ask. */
  environmentType: EnvironmentType | null;
  hasStoredPassword: boolean;
  status: FileValidationStatus;
}

export type AutoValidateDecision =
  | "run"
  | "disabled"
  | "outside-layout"
  | "unknown-environment"
  | "prod"
  | "no-password"
  | "already-clean";

/** Decides whether a saved file is validated in the background. Any reason other than "run" skips it silently. */
export function autoValidateDecision(input: AutoValidateInput): AutoValidateDecision {
  if (!input.enabled) return "disabled";
  if (!input.inCpqLayout) return "outside-layout";
  if (input.environmentType === null) return "unknown-environment";
  if (input.environmentType === "prod") return "prod";
  if (!input.hasStoredPassword) return "no-password";
  if (input.status === "clean") return "already-clean";
  return "run";
}

/**
 * Runs keyed jobs one at a time. A key that is already waiting is not queued twice;
 * a key that is running is queued once more, so the latest saved text is always checked.
 */
export class SerialQueue {
  private readonly waiting: string[] = [];
  private readonly jobs = new Map<string, () => Promise<void>>();
  private running: string | null = null;
  private idle: Promise<void> = Promise.resolve();
  private resolveIdle: (() => void) | null = null;

  enqueue(key: string, job: () => Promise<void>): void {
    this.jobs.set(key, job);
    if (!this.waiting.includes(key)) this.waiting.push(key);
    if (this.running === null) this.start();
  }

  get size(): number {
    return this.waiting.length + (this.running === null ? 0 : 1);
  }

  /** Resolves when nothing is waiting or running (for tests). */
  whenIdle(): Promise<void> {
    return this.running === null && this.waiting.length === 0 ? Promise.resolve() : this.idle;
  }

  private start(): void {
    this.idle = new Promise((resolve) => (this.resolveIdle = resolve));
    void this.drain();
  }

  private async drain(): Promise<void> {
    for (;;) {
      const key = this.waiting.shift();
      if (key === undefined) break;
      const job = this.jobs.get(key);
      this.jobs.delete(key);
      if (job === undefined) continue;
      this.running = key;
      try {
        await job();
      } catch {
        // A failed background validation must not stop the queue; the job reports its own errors.
      }
      this.running = null;
    }
    this.resolveIdle?.();
    this.resolveIdle = null;
  }
}
