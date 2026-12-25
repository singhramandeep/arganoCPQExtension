import { test } from "node:test";
import assert from "node:assert/strict";
import { asOfText, groupTasks, isTextFile, parseMigrationTask, parseTask, parseTaskPage, safeFileName, shortTime, taskDescription, taskIdOf, taskOutcome, taskTime, taskTimeText, taskTooltip } from "../../src/shared/cpq-tasks.ts";
import type { CpqTask } from "../../src/shared/cpq-tasks.ts";

const NOW = new Date(2026, 11, 26, 15, 0).getTime();
const task = (raw: object): CpqTask => parseTask({ id: 1, ...raw }) as CpqTask;

test("a task is read as Oracle documents it, and missing parts have a readable text", () => {
  const read = parseTask({
    id: 41365769,
    name: "Export Prices",
    executionTime: "2026-12-26T10:00:00Z",
    dateAdded: "2026-12-26T09:00:00Z",
    dateModified: "2026-12-26T10:06:00Z",
    category: { lookupCode: "26", displayValue: "Data Table Export" },
    status: "Completed",
    result: "1 table",
    detailStatus: { message: "All rows exported", items: [] },
    files: [{ name: "datatable_1", type: "application/zip" }, { type: "text/plain" }],
    links: [],
  });
  assert.deepEqual(read, {
    id: 41365769,
    name: "Export Prices",
    category: "Data Table Export",
    status: "Completed",
    outcome: "succeeded",
    added: "2026-12-26T09:00:00Z",
    started: "2026-12-26T10:00:00Z",
    ended: "2026-12-26T10:06:00Z",
    message: "1 table. All rows exported",
    files: [{ name: "datatable_1", type: "application/zip" }],
    parts: [],
  });
  const bare = task({});
  assert.deepEqual([bare.name, bare.category, bare.status, bare.outcome, bare.files], ["Task 1", "Other", "Unknown", "running", []]);
  for (const bad of [null, [], "x", {}, { id: "abc" }, { id: -1 }, { id: 1.5 }]) assert.equal(parseTask(bad), null);
  assert.equal(parseTask({ id: "12" })?.id, 12);
});

test("a migration shows its parts, whether CPQ sends them as a list or a collection", () => {
  const part = { category: "COMMERCE", categoryLabel: "Commerce", date: "2026-12-24T14:32:04.359Z", status: "Successful", statusMessage: "Warning occurred." };
  const raw = { taskId: 7, owner: "x", status: "Failed", statusLabel: "Failed", description: "Package 24D", date: "2026-12-24T14:41:23.738Z", taskCategory: { value: 19, displayValue: "Migrate" } };
  for (const categories of [[part], { items: [part] }]) {
    const read = parseMigrationTask({ ...raw, categories });
    assert.equal(read?.category, "Migration: Migrate");
    assert.equal(read?.outcome, "failed");
    assert.equal(read?.started, null);
    assert.deepEqual(read?.parts, [{ label: "Commerce", status: "Successful", outcome: "succeeded", date: part.date, message: "Warning occurred." }]);
  }
  assert.deepEqual(parseMigrationTask(raw)?.parts, []);
  assert.equal(parseMigrationTask({ id: 7 }), null);
});

test("an answer that is not a list is not read as an empty one", () => {
  assert.equal(parseTaskPage({ message: "no" }, parseTask), null);
  assert.equal(parseTaskPage("<html>", parseTask), null);
  assert.deepEqual(parseTaskPage({ items: [] }, parseTask), []);
  assert.equal(parseTaskPage([{ id: 1 }, { bad: true }], parseTask)?.length, 1);
});

test("only a status that is certainly an end counts as one", () => {
  const cases: [string, string, string][] = [
    ["Completed", "", "succeeded"],
    ["Successful", "", "succeeded"],
    ["Completed", "Failed", "failed"],
    ["Completed", "0 errors", "succeeded"],
    ["Completed with errors", "", "failed"],
    ["Snapshot Cancelled", "", "failed"],
    ["Cancellation Requested", "", "running"],
    ["Failed", "", "failed"],
    ["Aborted", "", "failed"],
    ["In Progress", "", "running"],
    ["Incomplete", "", "running"],
    ["Pending", "", "waiting"],
    ["Queued", "", "waiting"],
    ["Waiting", "", "waiting"],
    ["Something new", "", "running"],
    ["", "", "running"],
  ];
  for (const [status, result, expected] of cases) assert.equal(taskOutcome(status, result), expected, `${status} / ${result}`);
});

test("tasks are grouped by category, newest first", () => {
  const groups = groupTasks([
    task({ id: 1, category: { displayValue: "Export" }, dateModified: "2026-12-24T10:00:00Z" }),
    task({ id: 2, category: { displayValue: "Export" }, dateModified: "2026-12-26T10:00:00Z" }),
    task({ id: 3, category: { displayValue: "Export" }, dateModified: "2026-12-25T10:00:00Z" }),
    task({ id: 9, category: { displayValue: "Deploy" } }),
  ]);
  assert.deepEqual(groups.map((g) => [g.category, g.tasks.map((t) => t.id)]), [["Deploy", [9]], ["Export", [2, 3, 1]]]);
  const unreadable = groupTasks([task({ id: 1, dateModified: "2026-12-26T10:00:00Z" }), task({ id: 5, dateModified: "yesterday" }), task({ id: 3, dateModified: "2026-12-25T10:00:00Z" })]);
  assert.deepEqual(unreadable[0].tasks.map((t) => t.id), [5, 3, 1], "the task numbers decide when a date cannot be read");
});

test("dates are shown short, and one that cannot be read as it came", () => {
  assert.equal(shortTime(new Date(2026, 11, 24, 14, 32).getTime(), NOW), "24 Dec 14:32");
  assert.equal(shortTime(new Date(2025, 0, 5, 9, 5).getTime(), NOW), "5 Jan 2025 09:05");
  assert.equal(asOfText(new Date(2026, 11, 26, 14, 32).getTime(), NOW), "as of 14:32");
  assert.equal(asOfText(new Date(2026, 11, 25, 14, 32).getTime(), NOW), "as of 25 Dec 14:32");
  assert.equal(taskTimeText("12/24/2026 2:32 PM", NOW), "24 Dec 14:32");
  assert.equal(taskTimeText("last week", NOW), "last week");
  assert.equal(taskTime("2026-12-24"), null, "a day alone is no time");
  assert.equal(taskTime("99:99"), null);
  const shown = task({ name: "Export", status: "Completed", executionTime: "12/24/2026 2:26 PM", dateModified: "12/24/2026 2:32 PM", result: "ok" });
  assert.equal(taskDescription(shown, NOW), "Completed · 24 Dec 14:32");
  assert.equal(taskTooltip(shown, NOW), "Export\nTask number: 1\nStatus: Completed\nStarted: 24 Dec 14:26\nLast change: 24 Dec 14:32\nok");
  const queued = task({ name: "Export", status: "Pending", dateAdded: "12/24/2026 2:20 PM" });
  assert.equal(taskDescription(queued, NOW), "Pending · 24 Dec 14:20");
  assert.equal(queued.started, null, "the time in the queue is not part of the run");
  assert.match(taskTooltip(queued, NOW), /\nAdded: 24 Dec 14:20/);
});

test("the task number is found in valid JSON and in Oracle's own example", () => {
  assert.equal(taskIdOf('{"taskId":12345678,"links":[]}'), 12345678);
  assert.equal(taskIdOf("{ taskId: 12345678 }"), 12345678);
  assert.equal(taskIdOf('{"taskId":"77"}'), 77);
  for (const none of ["", "{}", '{"taskId":null}', '{"taskId":0}', "<html>"]) assert.equal(taskIdOf(none), null);
});

test("a file name of CPQ cannot leave the folder the user chose", () => {
  assert.equal(safeFileName("datatable_1"), "datatable_1");
  assert.equal(safeFileName("../../etc/passwd"), "passwd");
  assert.equal(safeFileName("..\\..\\a.zip"), "a.zip");
  assert.equal(safeFileName('a:b*"c?.log'), "a-b--c-.log");
  for (const empty of ["", "..", "/", "..."]) assert.equal(safeFileName(empty), "cpq-task-file");
});

test("only real text opens in a tab", () => {
  const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);
  assert.equal(isTextFile("text/plain;charset=UTF-8", bytes("log")), true);
  assert.equal(isTextFile("application/json", bytes("{}")), true);
  assert.equal(isTextFile("text/plain", bytes("PK\u0003\u0004")), false, "a zip with the wrong type");
  assert.equal(isTextFile("text/plain", new Uint8Array([65, 0, 66])), false);
  assert.equal(isTextFile("application/octet-stream", bytes("log")), false);
  assert.equal(isTextFile("", bytes("log")), false);
});
