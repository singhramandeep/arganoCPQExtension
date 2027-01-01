// The CPQ Tasks page: criteria, what stays known after a search, filters and order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMigrationTask, parseTask, parseTaskFiles } from "../../src/shared/cpq-tasks.ts";
import type { CpqTask } from "../../src/shared/cpq-tasks.ts";
import { ALL_CRITERIA, canCancel, canDelete, categoriesOf, countsOf, listed, mayChangeTasks, mergeTasks, NEW_TASK_VIEW, parseCriteria, parseTaskFilters, taskDuration, taskKey, visibleTasks, withTaskSort } from "../../src/shared/task-table.ts";
import type { TaskRecord } from "../../src/shared/task-table.ts";

const task = (id: number, more: object = {}): CpqTask => parseTask({ id, name: `Export ${id}`, category: { lookupCode: "26", displayValue: "Data Table Export" }, status: "Completed", dateAdded: `12/${id}/2026 1:00 PM`, executionTime: `12/${id}/2026 1:00 PM`, dateModified: `12/${id}/2026 1:0${id % 10} PM`, ...more }) as CpqTask;
const migration = (id: number, more: object = {}): CpqTask => parseMigrationTask({ taskId: id, description: "Package", status: "Successful", date: "2026-12-24T14:41:23Z", ...more }) as CpqTask;
const record = (of: CpqTask, more: Partial<TaskRecord> = {}): TaskRecord => ({ task: of, detailsAt: null, goneAt: null, ...more });
const ids = (records: readonly TaskRecord[]): string[] => records.map((one) => taskKey(one.task));

test("only known criteria are asked for, and the migrations are no category number", () => {
  assert.deepEqual(parseCriteria(["26", "migrations", "99", 13]), ["26", "migrations"]);
  assert.deepEqual(parseCriteria("26"), []);
  assert.deepEqual(categoriesOf(["migrations"]), []);
  assert.deepEqual(categoriesOf(ALL_CRITERIA), [13, 17, 26, 51, 52]);
});

test("a task is gone only when the whole list of its category was read", () => {
  const known = [record(task(1)), record(migration(1)), record(task(3, { category: { displayValue: "New kind" } }))];
  const after = mergeTasks(known, [task(2)], ["26"], 50);
  assert.deepEqual(after.map((one) => [taskKey(one.task), one.goneAt]), [["t2", null], ["t1", 50], ["m1", null], ["t3", null]]);
  assert.equal(mergeTasks(after, [], ["26"], 90).find((one) => one.task.id === 1 && !one.task.isMigration)?.goneAt, 50, "the first time counts");
  assert.equal(mergeTasks(after, [task(1)], ["26"], 90)[0].goneAt, null, "it is back");
  assert.equal(mergeTasks(known, [], [], 50).every((one) => one.goneAt === null), true, "a list that failed says nothing");
});

test("the details of an ended task stay, but not when its status changed or it was still running", () => {
  const files = [{ name: "a.zip", type: "application/zip" }];
  const known = record({ ...task(1), files }, { detailsAt: 7 });
  assert.deepEqual(mergeTasks([known], [task(1)], ["26"], 50)[0], { task: { ...task(1), files }, detailsAt: 7, goneAt: null });
  assert.equal(mergeTasks([known], [task(1, { status: "Failed" })], ["26"], 50)[0].detailsAt, null);
  assert.equal(mergeTasks([record({ ...task(1, { status: "Mystery" }), files }, { detailsAt: 7 })], [task(1, { status: "Mystery" })], ["26"], 50)[0].detailsAt, null, "an unknown status is never final");
});

test("the list has the tasks of the last search, newest first", () => {
  const records = [record(task(1)), record(task(4)), record(task(2, { category: { lookupCode: "13", displayValue: "Data Table Upload" } }))];
  assert.deepEqual(ids(listed({ records, criteria: ["26"] })), ["t4", "t1"]);
  assert.deepEqual(countsOf([record(task(1, { status: "In Progress" })), record(task(2, { status: "In Progress" }), { goneAt: 1 }), record(task(3, { status: "Failed" }))]), { running: 1, failed: 1 });
});

test("every filter works on the fetched tasks, both days of the range included", () => {
  const records = [record({ ...task(5), files: [{ name: "a", type: "" }] }), record(task(4, { status: "Failed" })), record(migration(3))];
  const shown = (filters: object): string[] => ids(visibleTasks(records, { sort: null, filters: parseTaskFilters(filters) }));
  assert.deepEqual(shown({ text: "EXPORT 5" }), ["t5"]);
  assert.deepEqual(shown({ text: "4" }), ["t4"]);
  assert.deepEqual(shown({ outcome: "failed" }), ["t4"]);
  assert.deepEqual(shown({ outcome: "nonsense", from: "yesterday" }), ["t5", "t4", "m3"]);
  assert.deepEqual(shown({ category: "Migration" }), ["m3"]);
  assert.deepEqual(shown({ onlyWithFiles: true }), ["t5"]);
  assert.deepEqual(shown({ from: "2026-12-04", to: "2026-12-04" }), ["t4"]);
  assert.deepEqual(shown({ from: "2026-12-05" }), ["t5", "m3"]);
});

test("dates and numbers sort down first, and a second click turns the order", () => {
  const records = [record(task(5)), record(task(9)), record(migration(3))];
  const once = withTaskSort(NEW_TASK_VIEW, "id");
  assert.deepEqual(ids(visibleTasks(records, once)), ["t9", "t5", "m3"]);
  assert.deepEqual(ids(visibleTasks(records, withTaskSort(once, "id"))), ["m3", "t5", "t9"]);
  assert.deepEqual(ids(visibleTasks(records, withTaskSort(NEW_TASK_VIEW, "name"))), ["t5", "t9", "m3"]);
});

test("a duration needs both times and an end", () => {
  assert.equal(taskDuration(task(5)), 5 * 60_000);
  assert.equal(taskDuration(migration(3)), null);
  assert.equal(taskDuration(task(5, { status: "Running" })), null);
});

test("cancel and delete need the setting, a test site and the right state", () => {
  assert.equal(mayChangeTasks(true, { type: "non-prod" }), true);
  assert.equal(mayChangeTasks(true, { type: "prod" }), false);
  assert.equal(mayChangeTasks(true, { type: "anything" }), false);
  assert.equal(mayChangeTasks(false, { type: "non-prod" }), false);
  assert.equal(mayChangeTasks(true, { type: "non-prod", mode: "read-only" }), false);
  assert.equal(mayChangeTasks(true, undefined), false, "an environment that is not in the settings any more");
  const [running, done] = [record(task(1, { status: "In Progress" })), record(task(2))];
  assert.deepEqual([canCancel(running), canDelete(running), canCancel(done), canDelete(done)], [true, false, false, true]);
  assert.equal(canDelete({ ...done, goneAt: 1 }), false);
  assert.equal(canDelete(record(migration(3))), false, "CPQ must say it for a migration");
  assert.equal(canDelete(record(migration(3, { isDelete: true }))), true);
});

test("both forms of a file list are read, and the log messages of a migration package", () => {
  assert.deepEqual(parseTaskFiles({ items: [{ name: "a.zip", type: "application/zip" }, {}] }), [{ name: "a.zip", type: "application/zip" }]);
  assert.deepEqual(parseTaskFiles([{ name: "run.log" }]), [{ name: "run.log", type: "" }]);
  assert.equal(parseTaskFiles({ error: "x" }), null);
  const parts = task(1, { detailStatus: { message: "Done", items: [{ entity: "Util Library", status: "Successful", summary: [{ level: "INFO", messages: [{ date: "today", levelLabel: "Information", message: "2 libraries" }] }] }] } }).parts;
  assert.deepEqual(parts, [{ label: "Util Library", status: "Successful", outcome: "succeeded", date: null, message: "", log: ["today · Information · 2 libraries"] }]);
});

test("a task that CPQ no longer has leaves the cache after 30 days", () => {
  const day = 24 * 60 * 60 * 1000;
  const [record] = mergeTasks([], [task(1)], ["26"], 0);
  const gone = [{ ...record, goneAt: 1 }];
  assert.equal(mergeTasks(gone, [], ["26"], 30 * day).length, 1);
  assert.equal(mergeTasks(gone, [], ["26"], 31 * day).length, 0);
});
