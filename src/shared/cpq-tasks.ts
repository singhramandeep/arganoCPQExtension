// CPQ tasks: jobs on the CPQ server, such as an export, a migration or a Process deployment. Reads the answers of
// `/tasks` and `/migrationTasks` and decides how a task is grouped, ordered and shown. Nothing here calls CPQ.

/** The categories Oracle documents for `/tasks`: data table import, deploy and export, and migration import and export. */
export const TASK_CATEGORIES: readonly number[] = [13, 17, 26, 51, 52];
/** Those of them that import or export a migration package. */
export const MIGRATION_CATEGORIES: readonly number[] = [51, 52];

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
  /** Log messages of this part; empty when CPQ sends none. */
  log: string[];
}

export interface CpqTask {
  id: number;
  /** From `/migrationTasks`. Its number can be the same as that of a task of `/tasks`. */
  isMigration: boolean;
  /** The number of the category, one of `TASK_CATEGORIES`; null when CPQ gives another or none. */
  code: number | null;
  /** What CPQ says about a migration; null when it says nothing. */
  canCancel: boolean | null;
  canDelete: boolean | null;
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
  /** Why CPQ gave no list of files, for the user. */
  filesNote?: string;
  parts: MigrationPart[];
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
  const code = isRecord(raw.category) ? Number(raw.category.lookupCode) : Number.NaN;
  return {
    id,
    isMigration: false,
    code: TASK_CATEGORIES.includes(code) ? code : null,
    canCancel: null,
    canDelete: null,
    name: text(raw.name) || `Task ${id}`,
    category: category || "Other",
    status: status || "Unknown",
    outcome: taskOutcome(status, result),
    added: orNull(text(raw.dateAdded)),
    started: orNull(text(raw.executionTime)),
    ended: orNull(text(raw.dateModified)),
    message: [...new Set([result, detail])].filter((part) => part !== "").join(". "),
    files: withFile(parseTaskFiles(raw.files) ?? [], fileInResult(raw)),
    parts: isRecord(raw.detailStatus) ? (itemsOf(raw.detailStatus.items) ?? []).map(parseEntity) : [],
  };
}

export const withFile = (files: CpqTaskFile[], name: string | null): CpqTaskFile[] => (name === null || files.some((file) => file.name === name || file.name.replace(/\.\w+$/, "") === name) ? files : [...files, { name, type: "" }]);

const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

/** The files of a task: from the task itself or from `/tasks/{id}/files`. Null when the answer is not a list. */
export function parseTaskFiles(raw: unknown): CpqTaskFile[] | null {
  const items = itemsOf(raw);
  if (items === null) return null;
  return items.flatMap((item) => {
    if (!isRecord(item)) return [];
    const name = text(item.name) || nameInLink(item.links);
    return name === "" ? [] : [{ name, type: text(item.type) }];
  });
}

/** The end of the address of a file, for a file that CPQ sends without a name. */
function nameInLink(links: unknown): string {
  const href = (itemsOf(links) ?? []).flatMap((link) => (isRecord(link) ? [text(link.href)] : [])).find((one) => /\/files\/[^/?#]+/.test(one));
  const name = /\/files\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Some tasks name their file only in the result, such as `datatable_1571422724473`. Null when the result is words. */
export const fileInResult = (raw: unknown): string | null => {
  const result = isRecord(raw) ? text(raw.result) : "";
  return /^[\w-]+\.[a-z]{2,4}$/i.test(result) || /^[a-z][\w-]*_\d{6,}$/i.test(result) ? result : null;
};

/** One entry of `detailStatus.items`, such as Util Library, with its log messages. */
function parseEntity(raw: Record<string, unknown>): MigrationPart {
  const status = text(raw.status);
  const messages = (itemsOf(raw.summary) ?? []).flatMap((summary) => itemsOf(summary.messages) ?? []);
  const log = messages.map((message) => [text(message.date), text(message.levelLabel) || text(message.level), text(message.message)].filter((part) => part !== "").join(" · ")).filter((line) => line !== "");
  return { label: text(raw.entity) || "Part", status: status || "Unknown", outcome: taskOutcome(status), date: null, message: "", log };
}

function parseMigrationPart(raw: Record<string, unknown>): MigrationPart {
  const status = text(raw.statusLabel) || text(raw.status);
  return { label: text(raw.categoryLabel) || text(raw.category) || "Part", status: status || "Unknown", outcome: taskOutcome(status), date: orNull(text(raw.date)), message: text(raw.statusMessage), log: [] };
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
    isMigration: true,
    code: null,
    canCancel: flag(raw.isCancel),
    canDelete: flag(raw.isDelete),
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

/** CPQ will not change it any more. */
export const isFinished = ({ outcome }: Pick<CpqTask, "outcome">): boolean => outcome === "succeeded" || outcome === "failed";

/** Newest first. The number of a task grows, so it is used when one of the dates cannot be read. */
export function newestFirst(tasks: readonly CpqTask[]): CpqTask[] {
  const times = new Map(tasks.map((task) => [task, taskTime(latestTime(task))]));
  const allDated = tasks.every((task) => times.get(task) !== null);
  return [...tasks].sort((a, b) => (allDated ? (times.get(b) ?? 0) - (times.get(a) ?? 0) : 0) || b.id - a.id);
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
