// CPQ tasks: jobs on the CPQ server, such as an export, a migration or a Process deployment. Reads the answers of
// `/tasks` and `/migrationTasks` and decides how a task is grouped, ordered and shown. Nothing here calls CPQ.

/** The categories Oracle documents for `/tasks`: data table import, deploy and export, and migration import and export. */
export const TASK_CATEGORIES: readonly number[] = [13, 17, 26, 51, 52];
/** How many tasks of a category are shown, and how many **Show more** adds. */
export const TASKS_SHOWN = 10;

/** `waiting`: in the queue of CPQ. An unknown status counts as running, so that it is never reported as finished. */
export type TaskOutcome = "waiting" | "running" | "succeeded" | "failed";

/** Icons of the Explorer; the legend shows the same rows. */
export const TASK_LOOKS: Readonly<Record<TaskOutcome, { icon: string; iconWords: string; meaning: string }>> = {
  succeeded: { icon: "pass", iconWords: "Circle with a tick", meaning: "The task is completed." },
  failed: { icon: "error", iconWords: "Circle with a cross", meaning: "The task failed or was cancelled." },
  running: { icon: "sync", iconWords: "Two round arrows", meaning: "The task was still running when the list was fetched, or has a status that the extension does not know." },
  waiting: { icon: "clock", iconWords: "Clock", meaning: "The task was waiting in the queue of CPQ when the list was fetched." },
};

export interface CpqTaskFile {
  name: string;
  type: string;
}

/** One part of a migration, such as Commerce or Util Library. */
export interface MigrationPart {
  label: string;
  status: string;
  outcome: TaskOutcome;
  date: string | null;
  message: string;
}

export interface CpqTask {
  id: number;
  name: string;
  category: string;
  status: string;
  outcome: TaskOutcome;
  /** The three times as CPQ sent them; Oracle does not document the format. A task can wait in the queue between added and started. */
  added: string | null;
  started: string | null;
  ended: string | null;
  /** What CPQ says about the result; empty when it says nothing. */
  message: string;
  files: CpqTaskFile[];
  parts: MigrationPart[];
}

export interface TaskGroup {
  category: string;
  tasks: CpqTask[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const orNull = (value: string): string | null => (value === "" ? null : value);

/** The rows of a page, or null when the answer is not a list. */
function itemsOf(raw: unknown): Record<string, unknown>[] | null {
  const items = isRecord(raw) ? raw.items : raw;
  return Array.isArray(items) ? items.filter(isRecord) : null;
}

/** `result` can say that a completed task did not do its work. */
export function taskOutcome(status: string, result = ""): TaskOutcome {
  const value = status.toLowerCase();
  // "Cancellation Requested" is not finished yet.
  if (/fail|error|abort|cancell?ed|reject|terminated/.test(value)) return "failed";
  if (/complete|success|succeeded|finished|^done$/.test(value) && !/incomplete|not complete/.test(value)) return /^(fail|error|abort|cancell?ed)/i.test(result) ? "failed" : "succeeded";
  return /queue|pending|waiting|scheduled|not started/.test(value) ? "waiting" : "running";
}

/** One task of `/tasks`, or null when it has no number. */
export function parseTask(raw: unknown): CpqTask | null {
  if (!isRecord(raw)) return null;
  const id = Number(raw.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const category = isRecord(raw.category) ? text(raw.category.displayValue) || text(raw.category.lookupCode) : text(raw.category);
  const status = text(raw.status);
  const result = text(raw.result);
  const detail = isRecord(raw.detailStatus) ? text(raw.detailStatus.message) : "";
  const files = (itemsOf(raw.files) ?? []).map((file) => ({ name: text(file.name), type: text(file.type) })).filter((file) => file.name !== "");
  return {
    id,
    name: text(raw.name) || `Task ${id}`,
    category: category || "Other",
    status: status || "Unknown",
    outcome: taskOutcome(status, result),
    added: orNull(text(raw.dateAdded)),
    started: orNull(text(raw.executionTime)),
    ended: orNull(text(raw.dateModified)),
    message: [...new Set([result, detail])].filter((part) => part !== "").join(". "),
    files,
    parts: [],
  };
}

function parseMigrationPart(raw: Record<string, unknown>): MigrationPart {
  const status = text(raw.statusLabel) || text(raw.status);
  return { label: text(raw.categoryLabel) || text(raw.category) || "Part", status: status || "Unknown", outcome: taskOutcome(status), date: orNull(text(raw.date)), message: text(raw.statusMessage) };
}

/** One task of `/migrationTasks`; CPQ gives only the time it was completed. */
export function parseMigrationTask(raw: unknown): CpqTask | null {
  if (!isRecord(raw)) return null;
  const id = Number(raw.taskId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const kind = isRecord(raw.taskCategory) ? text(raw.taskCategory.displayValue) : "";
  const status = text(raw.statusLabel) || text(raw.status);
  return {
    id,
    name: text(raw.description) || kind || `Migration ${id}`,
    category: kind === "" ? "Migration" : `Migration: ${kind}`,
    status: status || "Unknown",
    outcome: taskOutcome(status),
    added: null,
    started: null,
    ended: orNull(text(raw.date)),
    message: text(raw.statusMessage),
    files: [],
    parts: (itemsOf(raw.categories) ?? []).map(parseMigrationPart),
  };
}

/** Parses a page of either list; null when the answer is not a list. */
export function parseTaskPage(raw: unknown, parse: (item: unknown) => CpqTask | null): CpqTask[] | null {
  return itemsOf(raw)?.map(parse).filter((task) => task !== null) ?? null;
}

/** Milliseconds, or null for a text that is not certainly a date with a time. */
export function taskTime(value: string | null): number | null {
  if (value === null || !/\d{1,2}:\d{2}/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

const latestTime = ({ ended, started, added }: Pick<CpqTask, "ended" | "started" | "added">): string | null => ended ?? started ?? added;

/** Newest first. The number of a task grows, so it is used when one of the dates cannot be read. */
function newestFirst(tasks: readonly CpqTask[]): CpqTask[] {
  const times = new Map(tasks.map((task) => [task, taskTime(latestTime(task))]));
  const allDated = tasks.every((task) => times.get(task) !== null);
  return [...tasks].sort((a, b) => (allDated ? (times.get(b) ?? 0) - (times.get(a) ?? 0) : 0) || b.id - a.id);
}

export function groupTasks(tasks: readonly CpqTask[]): TaskGroup[] {
  const byCategory = new Map<string, CpqTask[]>();
  for (const task of tasks) byCategory.set(task.category, [...(byCategory.get(task.category) ?? []), task]);
  return [...byCategory].map(([category, list]) => ({ category, tasks: newestFirst(list) })).sort((a, b) => a.category.localeCompare(b.category));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number): string => String(n).padStart(2, "0");

/** `24 Dec 14:32` on this computer's clock, with the year when it is not this one. */
export function shortTime(at: number, now: number): string {
  const date = new Date(at);
  const year = date.getFullYear() === new Date(now).getFullYear() ? "" : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** When the list was fetched: only the time for today. */
export function asOfText(at: number, now: number): string {
  const full = shortTime(at, now);
  return `as of ${new Date(at).toDateString() === new Date(now).toDateString() ? full.slice(-5) : full}`;
}

/** A date of CPQ; one that cannot be read is shown as it came. */
export function taskTimeText(value: string | null, now: number): string {
  const time = taskTime(value);
  return time === null ? (value ?? "") : shortTime(time, now);
}

export function taskDescription(task: Pick<CpqTask, "status" | "added" | "started" | "ended">, now: number): string {
  return [task.status, taskTimeText(latestTime(task), now)].filter((part) => part !== "").join(" · ");
}

export function taskTooltip(task: CpqTask, now: number): string {
  const line = (label: string, value: string): string => (value === "" ? "" : `${label}: ${value}`);
  return [task.name, line("Task number", String(task.id)), line("Status", task.status), line("Added", taskTimeText(task.added, now)), line("Started", taskTimeText(task.started, now)), line("Last change", taskTimeText(task.ended, now)), task.message]
    .filter((part) => part !== "")
    .join("\n");
}

/** The number in the answer to a started task. Oracle's own example is not valid JSON, so this reads the text. */
export function taskIdOf(answer: string): number | null {
  const id = Number(/"?taskId"?\s*:\s*"?(\d+)/.exec(answer)?.[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** A name that a file system accepts, from a name that CPQ sent. */
export function safeFileName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? "";
  const clean = last.replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/^\.+|[. ]+$/g, "");
  return clean === "" ? "cpq-task-file" : clean;
}

/** Text opens in a tab; anything else is saved. The bytes decide for a zip, because CPQ names files without an ending. */
export function isTextFile(contentType: string, data: Uint8Array): boolean {
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  return !isZip && /^(text\/|application\/(json|xml)\b)/i.test(contentType) && !data.subarray(0, 4096).includes(0);
}
