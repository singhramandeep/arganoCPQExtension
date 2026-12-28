// Watched tasks: how often CPQ is asked, when it stops, and what the user reads at the end. Pure.

import type { CpqTask } from "./cpq-tasks.ts";
import { elapsedText } from "./elapsed.ts";
import { taskDuration } from "./task-table.ts";

export const WATCH_EVERY_MS = 15_000;
export const WATCH_LIMIT_MS = 4 * 60 * 60 * 1000;
/** Failed looks in a row. */
export const WATCH_FAILURES = 5;
/** The page reads running tasks for this long after the last search or refresh. */
export const UPDATE_LIMIT_MS = 30 * 60 * 1000;
/** So many of them, the newest first, because each one is a request. */
export const UPDATE_TASKS = 10;

export interface WatchedTask {
  customer: string;
  environment: string;
  /** `taskKey`. */
  key: string;
  name: string;
  /** `ownerKey`: with another address or login, the same number is another task. */
  site: string;
}

export const isSameWatch = (a: WatchedTask, b: WatchedTask): boolean => a.customer === b.customer && a.environment === b.environment && a.key === b.key;

/** The storage can hold anything. */
export function parseWatched(raw: unknown): WatchedTask[] {
  return (Array.isArray(raw) ? (raw as Partial<WatchedTask>[]) : []).flatMap((one) => {
    const { customer, environment, key, name, site } = one ?? {};
    return typeof customer === "string" && typeof environment === "string" && typeof key === "string" && typeof name === "string" && typeof site === "string" ? [{ customer, environment, key, name, site }] : [];
  });
}

/** `✓ Export Prices succeeded on Acme / DEV after 2 min 10 s.` */
export function endText({ customer, environment }: Pick<WatchedTask, "customer" | "environment">, task: CpqTask): string {
  const time = taskDuration(task);
  const how = task.outcome === "succeeded" ? "✓" : "✗";
  return `${how} ${task.name} (task ${task.id}) on ${customer} / ${environment}: ${task.status}${time === null ? "" : ` after ${elapsedText(time)}`}.`;
}
