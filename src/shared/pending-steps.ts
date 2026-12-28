// Which steps of Run All Steps still have to finish. A step in this list has no tick on the settings page, although its files
// of an earlier run are there and still used. It leaves the list when it runs successfully, however it was started. Pure.

import { ALL_SETUP_ACTIONS } from "./environment-setup.ts";
import type { AnySetupStep } from "./environment-setup.ts";

export const PENDING_STEPS_KEY = "argano.bml.pendingSteps";
/** By `environmentKey`. */
export type PendingSteps = Readonly<Record<string, readonly AnySetupStep[]>>;

export function parsePendingSteps(raw: unknown): PendingSteps {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).flatMap(([place, steps]) => (Array.isArray(steps) ? [[place, ALL_SETUP_ACTIONS.filter((step) => steps.includes(step))]] : [])));
}

export const withPending = (pending: PendingSteps, place: string, steps: readonly AnySetupStep[]): PendingSteps => ({
  ...pending,
  [place]: ALL_SETUP_ACTIONS.filter((step) => steps.includes(step) || pending[place]?.includes(step) === true),
});

/** `place` is empty for a step that was started without its environment: then no environment waits for it any more. */
export function withoutPending(pending: PendingSteps, place: string, step: AnySetupStep): PendingSteps {
  return Object.fromEntries(
    Object.entries(pending)
      .map(([key, steps]) => [key, place === "" || key === place ? steps.filter((s) => s !== step) : steps] as const)
      .filter(([, steps]) => steps.length > 0),
  );
}

export interface StepsState {
  /** Finished before, by its files or its record. */
  isFinished: boolean;
  pending: readonly AnySetupStep[];
  /** The steps of the Run All Steps that runs now for this environment; null without one. */
  running: readonly AnySetupStep[] | null;
}

export type StepMark = "done" | "open" | "notInRun";

export function stepMarkOf(step: AnySetupStep, { isFinished, pending, running }: StepsState): StepMark {
  if (running !== null && !running.includes(step)) return "notInRun";
  return isFinished && !pending.includes(step) ? "done" : "open";
}
