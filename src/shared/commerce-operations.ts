// Commerce operations: a Process deployment, or a repopulation of a process's column data. Decides where they may run,
// what the user is asked, and what is remembered about the last Process deployment that was started here.

import type { Environment, EnvironmentType } from "./environments.ts";
import { shortTime, taskTime } from "./cpq-tasks.ts";
import type { CpqTask, TaskOutcome } from "./cpq-tasks.ts";

export type CommerceOperation = "deploy" | "repopulate";

export interface OperationTexts {
  /** `category` in the request to CPQ's Deployment Center. */
  category: string;
  button: string;
  question: (process: string, label: string) => string;
  detail: string;
  progress: string;
  succeeded: string;
  failed: string;
}

export const COMMERCE_OPERATIONS: Readonly<Record<CommerceOperation, OperationTexts>> = {
  deploy: {
    category: "DEPLOY_PROCESS",
    button: "Deploy Process",
    question: (process, label) => `Deploy the whole commerce process ${process} on ${label}?`,
    detail: "Every change that is saved in this process on CPQ goes live, also the changes of other people. Changes on this computer that are not saved to CPQ are not included.",
    progress: "Deploying",
    succeeded: "is deployed",
    failed: "was not deployed",
  },
  repopulate: {
    category: "REPOPULATE_COLUMN_DATA",
    button: "Repopulate Column Data",
    question: (process, label) => `Repopulate the column data of the commerce process ${process} on ${label}?`,
    detail: "This works on the data columns of the whole process on CPQ, for everyone who uses this site. It does not deploy anything.",
    progress: "Repopulating the column data of",
    succeeded: "has new column data",
    failed: "did not get new column data",
  },
};

export const NOT_ON_PRODUCTION = "Deploy Process and Repopulate Column Data are not available for production environments. Use the CPQ administration pages.";

/** Never on production, and there is no setting for it (user decision, 2026-12-26; TODO #48). */
export function canRunCommerceOperation(type: EnvironmentType): boolean {
  return type === "non-prod";
}

/** The last Process deployment of one process that was started from this computer. */
export interface LastDeployment {
  taskId: number;
  /** This computer's clock. */
  startedAt: number;
  /** Missing while the result is not known, for example because the user stopped watching. */
  endedAt?: number;
  outcome: TaskOutcome;
  /** Only from CPQ's own start and end times. */
  durationMs?: number;
}

export type LastDeployments = Readonly<Record<string, LastDeployment>>;

/** With the site: after a change of the URL the same names stand for other deployments and other task numbers. */
export function deploymentKey(customer: string, { name, url }: Pick<Environment, "name" | "url">, process: string): string {
  return JSON.stringify([customer, name, url, process]);
}

/** Reads the stored value and drops what is not usable. */
export function parseLastDeployments(value: unknown): Record<string, LastDeployment> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const isUsable = (entry: unknown): boolean => {
    const e = entry as Partial<LastDeployment> | null;
    return typeof e === "object" && e !== null && typeof e.taskId === "number" && typeof e.startedAt === "number" && ["waiting", "running", "succeeded", "failed"].includes(e.outcome ?? "");
  };
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => isUsable(entry)));
}

const MAX_DURATION_MS = 7 * 86_400_000;

function durationOf(task: Pick<CpqTask, "started" | "ended">): number | undefined {
  const start = taskTime(task.started);
  const end = taskTime(task.ended);
  if (start === null || end === null || end <= start || end - start > MAX_DURATION_MS) return undefined;
  return end - start;
}

/** `seenAt` is when this computer saw the state. It is the end only for someone who was watching; later, CPQ's date is better. */
export function withTaskState(known: LastDeployment, task: Pick<CpqTask, "outcome" | "started" | "ended">, seenAt: number, isWatching: boolean): LastDeployment {
  const { taskId, startedAt } = known;
  if (task.outcome === "running" || task.outcome === "waiting") return { taskId, startedAt, outcome: task.outcome };
  const durationMs = durationOf(task);
  const endedAt = isWatching ? seenAt : (taskTime(task.ended) ?? startedAt);
  return { taskId, startedAt, outcome: task.outcome, endedAt, ...(durationMs === undefined ? {} : { durationMs }) };
}

function durationText(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The grey text on a commerce process row. "from here" says that deployments made elsewhere are not known. */
export function lastDeploymentText(last: LastDeployment, now: number): string {
  const { outcome, startedAt, endedAt, durationMs } = last;
  if (outcome === "waiting" || outcome === "running") return `deployment from here started ${shortTime(startedAt, now)}`;
  const when = shortTime(endedAt ?? startedAt, now);
  if (outcome === "failed") return `deployment from here failed ${when}`;
  return `deployed from here ${when}${durationMs === undefined ? "" : `, ${durationText(durationMs)}`}`;
}

export function lastDeploymentTooltip(last: LastDeployment, now: number): string {
  const { taskId, startedAt, endedAt, outcome, durationMs } = last;
  return [
    `Last deployment of the whole process that was started from this computer: ${outcome === "succeeded" ? "completed" : outcome === "failed" ? "failed" : "result not known yet; Search Tasks reads it"}`,
    `Task number: ${taskId}`,
    `Started: ${shortTime(startedAt, now)}`,
    ...(endedAt === undefined ? [] : [`Ended: ${shortTime(endedAt, now)}`]),
    ...(durationMs === undefined ? [] : [`Duration: ${durationText(durationMs)}`]),
    "Deployments that were made on the CPQ site or by other people are not shown here.",
  ].join("\n");
}
