// The CPQ Tasks page: what CPQ is asked, which tasks are known, and what the filters, the ticks and the order do with them.
// CPQ can choose tasks only by category, so every other filter works on tasks that are fetched already. Pure.

import { isReadOnly } from "./environments.ts";
import type { EnvironmentMode } from "./environments.ts";
import { isFinished, newestFirst, TASK_CATEGORIES, taskTime } from "./cpq-tasks.ts";
import type { CpqTask, TaskOutcome } from "./cpq-tasks.ts";

/** `/migrationTasks`, a list of its own. */
export const OTHER_MIGRATIONS = "migrations";

/** What the user chooses before a search, in the words of CPQ, so that the search, the filter and the table say the same. */
export const CRITERIA: readonly { key: string; label: string }[] = [
  { key: "13", label: "Data Table Upload" },
  { key: "17", label: "Data Table Deploy" },
  { key: "26", label: "Data Table Export" },
  { key: "51", label: "Migration Package Import" },
  { key: "52", label: "Migration Package Export" },
  { key: OTHER_MIGRATIONS, label: "Other migrations" },
];
export const ALL_CRITERIA: readonly string[] = CRITERIA.map(({ key }) => key);

/** The page and the stored list can hold anything. */
export const parseCriteria = (raw: unknown): string[] => ALL_CRITERIA.filter((key) => Array.isArray(raw) && raw.includes(key));

/** The numbers for `q`; empty when only the migrations are asked for. */
export const categoriesOf = (criteria: readonly string[]): number[] => TASK_CATEGORIES.filter((code) => criteria.includes(String(code)));

/** Both lists count on their own, so the number alone is not enough. */
export const taskKey = ({ id, isMigration }: Pick<CpqTask, "id" | "isMigration">): string => `${isMigration ? "m" : "t"}${id}`;

/** The task of a `taskKey`. */
export const taskOfKey = (key: string): Pick<CpqTask, "id" | "isMigration"> => ({ id: Number(key.slice(1)), isMigration: key.startsWith("m") });

/** How long the cache keeps what is not used, and a task that CPQ no longer has. */
export const TASK_CACHE_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** A task and what is known about it on this computer. */
export interface TaskRecord {
  task: CpqTask;
  /** When its details were read from CPQ after it had ended; null when they must be read (again). */
  detailsAt: number | null;
  /** When CPQ first no longer had it. */
  goneAt: number | null;
}

export interface TaskList {
  records: TaskRecord[];
  /** What the last search asked for. */
  criteria: string[];
  fetchedAt: number;
  /** A list that could not be read. */
  problems: string[];
}

/** A task of a category that Oracle does not document cannot be asked for alone. */
const isOf = (task: CpqTask, criteria: readonly string[]): boolean => (task.isMigration ? criteria.includes(OTHER_MIGRATIONS) : task.code === null ? categoriesOf(criteria).length > 0 : criteria.includes(String(task.code)));

/** The criteria with the one that lists this task, so that a task that the user asks for is always in the table. */
export const criteriaWith = (criteria: readonly string[], task: CpqTask): string[] => (isOf(task, criteria) ? [...criteria] : [...criteria, ...(task.isMigration ? [OTHER_MIGRATIONS] : task.code === null ? TASK_CATEGORIES.map(String) : [String(task.code)])]);

/** The details of an ended task do not change, and the list of CPQ often leaves its files and parts out. */
function withKnownDetails(task: CpqTask, known: TaskRecord | undefined): TaskRecord {
  if (known === undefined || known.detailsAt === null || !isFinished(task) || known.task.status !== task.status) return { task, detailsAt: null, goneAt: null };
  return { task: { ...task, message: known.task.message, files: known.task.files, ...(known.task.filesNote === undefined ? {} : { filesNote: known.task.filesNote }), parts: known.task.parts }, detailsAt: known.detailsAt, goneAt: null };
}

/**
 * Puts an answer of CPQ and what was known together. `complete`: the criteria whose list was read to the end. Only there can a
 * missing task be gone from CPQ; everywhere else it stays as it was.
 */
export function mergeTasks(known: readonly TaskRecord[], fetched: readonly CpqTask[], complete: readonly string[], now: number): TaskRecord[] {
  const before = new Map(known.map((record) => [taskKey(record.task), record]));
  const merged = new Map(fetched.map((task) => [taskKey(task), withKnownDetails(task, before.get(taskKey(task)))]));
  for (const [key, record] of before) {
    if (record.goneAt !== null && now - record.goneAt > TASK_CACHE_DAYS * DAY_MS) continue;
    // With no number of a category, no single list says that the task is gone.
    const isMissing = (record.task.isMigration || record.task.code !== null) && isOf(record.task, complete);
    if (!merged.has(key)) merged.set(key, isMissing ? { ...record, goneAt: record.goneAt ?? now } : record);
  }
  return [...merged.values()];
}

/** Puts one task that was read alone in its place. */
export const withRecord = (records: readonly TaskRecord[], next: TaskRecord): TaskRecord[] => records.map((record) => (taskKey(record.task) === taskKey(next.task) ? next : record));

/** The tasks of the last search. Others stay known, for a search that asks for them. */
export const listed = ({ records, criteria }: Pick<TaskList, "records" | "criteria">): TaskRecord[] => {
  const mine = new Map(records.filter(({ task }) => isOf(task, criteria)).map((record) => [record.task, record]));
  return newestFirst([...mine.keys()]).flatMap((task) => mine.get(task) ?? []);
};

/** A task that CPQ no longer has cannot be running. */
export const isOpen = ({ task, goneAt }: TaskRecord): boolean => goneAt === null && !isFinished(task);

export interface TaskCounts {
  running: number;
  failed: number;
}

export const countsOf = (records: readonly TaskRecord[]): TaskCounts => ({ running: records.filter(isOpen).length, failed: records.filter(({ task }) => task.outcome === "failed").length });

export const OUTCOME_WORDS: Readonly<Record<TaskOutcome, string>> = { waiting: "Waiting", running: "Running", succeeded: "Succeeded", failed: "Failed or cancelled" };

export interface TaskFilters {
  /** In the name or the number, without looking at capital letters. */
  text: string;
  category: string;
  outcome: TaskOutcome | "";
  /** `2026-12-28`, both days included; empty for no limit. */
  from: string;
  to: string;
  onlyWithFiles: boolean;
}

export const NO_TASK_FILTERS: TaskFilters = { text: "", category: "", outcome: "", from: "", to: "", onlyWithFiles: false };

export const TASK_COLUMNS = ["id", "name", "category", "status", "created", "changed", "duration", "files"] as const;
export type TaskColumn = (typeof TASK_COLUMNS)[number];

export interface TaskView {
  filters: TaskFilters;
  /** Null for newest first. */
  sort: { column: TaskColumn; isDown: boolean } | null;
  /** By `taskKey`. */
  selected: ReadonlySet<string>;
  /** The task whose details are shown below its row, or null. */
  open: string | null;
}

export const NEW_TASK_VIEW: TaskView = { filters: NO_TASK_FILTERS, sort: null, selected: new Set(), open: null };

export function parseTaskFilters(raw: unknown): TaskFilters {
  const given = (raw ?? {}) as Record<string, unknown>;
  const text = (key: string): string => (typeof given[key] === "string" ? given[key].trim() : "");
  const day = (key: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(text(key)) ? text(key) : "");
  const outcome = (Object.keys(OUTCOME_WORDS) as TaskOutcome[]).find((name) => name === given.outcome) ?? "";
  return { text: text("text"), category: text("category"), outcome, from: day("from"), to: day("to"), onlyWithFiles: given.onlyWithFiles === true };
}

const criterionOf = ({ code, isMigration }: CpqTask): string => (isMigration ? OTHER_MIGRATIONS : code === null ? "" : String(code));

/** What the category filter offers: always the categories of the search, then each kind of the others that was found. */
export function categoryChoices(records: readonly TaskRecord[]): { value: string; label: string }[] {
  const tasks = records.map(({ task }) => task);
  // CPQ can name a category in another language.
  const known = CRITERIA.map(({ key, label }) => ({ value: key, label: (key === OTHER_MIGRATIONS ? undefined : tasks.find((task) => criterionOf(task) === key)?.category) ?? label }));
  const others = [...new Set(tasks.filter(({ code }) => code === null).map(({ category }) => category))].sort((a, b) => a.localeCompare(b));
  return [...known, ...others.map((name) => ({ value: name, label: name }))];
}

/** CPQ gives a migration only the time it ended. */
const createdTime = ({ added, started, ended }: CpqTask): number | null => taskTime(added ?? started ?? ended);

/** Milliseconds, or null when the task has not ended or CPQ does not give both times. */
export function taskDuration(task: CpqTask): number | null {
  const [from, to] = [taskTime(task.started ?? task.added), taskTime(task.ended)];
  return !isFinished(task) || from === null || to === null || to < from ? null : to - from;
}

function isShown({ task }: TaskRecord, { text, category, outcome, from, to, onlyWithFiles }: TaskFilters): boolean {
  if (text !== "" && !`${task.id} ${task.name}`.toLowerCase().includes(text.toLowerCase())) return false;
  if (category !== "" && task.category !== category && criterionOf(task) !== category) return false;
  if (outcome !== "" && task.outcome !== outcome) return false;
  if (onlyWithFiles && task.files.length === 0) return false;
  if (from === "" && to === "") return true;
  const created = createdTime(task);
  if (created === null) return false;
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return (from === "" || created >= Date.parse(`${from}T00:00:00`)) && (to === "" || created < end.getTime());
}

/** Empty values come last when the order goes up. */
function compare(a: CpqTask, b: CpqTask, column: TaskColumn): number {
  const numbers = (x: number | null, y: number | null): number => (x === y ? 0 : x === null ? 1 : y === null ? -1 : x - y);
  if (column === "id") return a.id - b.id;
  if (column === "files") return a.files.length - b.files.length;
  if (column === "duration") return numbers(taskDuration(a), taskDuration(b));
  if (column === "created") return numbers(taskTime(a.added), taskTime(b.added));
  if (column === "changed") return numbers(taskTime(a.ended), taskTime(b.ended));
  return a[column].localeCompare(b[column], undefined, { numeric: true });
}

/** The rows that the filters leave, in the order of the table. `records` come newest first. */
export function visibleTasks(records: readonly TaskRecord[], { filters, sort }: Pick<TaskView, "filters" | "sort">): TaskRecord[] {
  const shown = records.filter((record) => isShown(record, filters));
  return sort === null ? shown : shown.sort((a, b) => (sort.isDown ? -1 : 1) * compare(a.task, b.task, sort.column));
}

const DOWN_FIRST: readonly TaskColumn[] = ["id", "created", "changed", "duration", "files"];

/** The first click sorts up, but numbers and dates down, because the highest is what the user looks for. */
export function withTaskSort(view: TaskView, column: TaskColumn): TaskView {
  return { ...view, sort: { column, isDown: view.sort?.column === column ? !view.sort.isDown : DOWN_FIRST.includes(column) } };
}

export function withTaskTick(view: TaskView, keys: readonly string[], isOn: boolean): TaskView {
  const selected = new Set(view.selected);
  for (const key of keys) isOn ? selected.add(key) : selected.delete(key);
  return { ...view, selected };
}

/** Never on production, and only when the user turned it on (user decision, 2026-12-28). */
export const mayChangeTasks = (isAllowed: boolean, environment: { type: string; mode?: EnvironmentMode } | undefined): boolean =>
  isAllowed && environment?.type === "non-prod" && !isReadOnly(environment);

/** For a migration, CPQ itself must say that it can be done. */
export const canCancel = (record: TaskRecord): boolean => isOpen(record) && (!record.task.isMigration || record.task.canCancel === true);
export const canDelete = ({ task, goneAt }: TaskRecord): boolean => goneAt === null && isFinished(task) && (!task.isMigration || task.canDelete === true);
