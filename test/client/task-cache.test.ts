// The Task cache on a real disk. All data here is made up.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CACHED_FILE, TaskCache } from "../../src/client/task-cache.ts";
import { TASK_CACHE_DAYS } from "../../src/shared/task-table.ts";
import type { TaskList } from "../../src/shared/task-table.ts";

let folder = "";
let cache: TaskCache;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "task-cache-"));
  cache = new TaskCache(folder);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const DEV = { customer: "Acme", environment: "DEV", site: "https://a" };
const TEST = { ...DEV, environment: "TEST" };
const list: TaskList = { records: [], criteria: ["26"], fetchedAt: 5, problems: [] };
const file = (size: number) => ({ contentType: "text/plain", at: 7, data: new Uint8Array(size).fill(65) });
const paths = (): string[] => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));

test("a list and a file are there in the next session, only for the same site", async () => {
  await cache.writeList(DEV, list);
  assert.equal(await cache.writeFile(DEV, "t1", "run.log", file(3)), true);
  const next = new TaskCache(folder);
  assert.deepEqual(next.readList(DEV), list);
  assert.deepEqual(next.readFile(DEV, "t1", "run.log"), file(3));
  assert.equal(next.readFile(DEV, "m1", "run.log"), null, "a migration with the same number");
  assert.equal(next.readList({ ...DEV, site: "https://b" }), undefined);
  assert.equal(next.readList(TEST), undefined);
  assert.equal(paths().some((path) => /acme|run\.log/i.test(path)), false, "no name of the customer or file on disk");
});

test("a list is stored although another window reads it all the time", async () => {
  await cache.writeList(DEV, list);
  const other = new TaskCache(folder);
  const reading = setInterval(() => other.readList(DEV), 1);
  try {
    for (let fetchedAt = 10; fetchedAt < 40; fetchedAt++) await cache.writeList(DEV, { ...list, fetchedAt });
  } finally {
    clearInterval(reading);
  }
  assert.equal(new TaskCache(folder).readList(DEV)?.fetchedAt, 39);
  assert.equal(paths().some((path) => path.endsWith(".part")), false);
});

test("a file that is too large is not kept", async () => {
  assert.equal(await cache.writeFile(DEV, "t1", "big", file(MAX_CACHED_FILE + 1)), false);
  assert.equal(cache.size(), 0);
});

test("clear and forget remove only what was asked for, also an earlier address", async () => {
  await cache.writeList(DEV, list);
  await cache.writeList({ ...DEV, site: "https://old" }, list);
  await cache.writeList(TEST, list);
  await cache.clear(DEV);
  assert.equal(cache.readList(DEV), undefined);
  assert.ok(cache.readList({ ...DEV, site: "https://old" }));
  await cache.forget("Acme", "DEV");
  assert.equal(cache.readList({ ...DEV, site: "https://old" }), undefined);
  assert.ok(cache.readList(TEST));
  await cache.clear();
  assert.equal(cache.size(), 0);
});

test("what was not used for 30 days goes, and then the oldest above the limit", async () => {
  const kept = (): boolean[] => ["a", "b", "c"].map((name) => paths().includes(stored[name]));
  const stored: Record<string, string> = {};
  for (const [name, days] of [["a", TASK_CACHE_DAYS + 1], ["b", 3], ["c", 1]] as const) {
    const before = new Set(paths());
    await cache.writeFile(DEV, "t1", name, file(10));
    stored[name] = paths().find((path) => !before.has(path) && !path.endsWith(".json")) ?? "";
    const at = new Date(Date.now() - days * 86_400_000);
    utimesSync(stored[name], at, at);
  }
  await cache.prune();
  assert.deepEqual(kept(), [false, true, true]);
  await cache.prune(Date.now(), 15);
  assert.deepEqual(kept(), [false, false, true]);
  assert.equal(paths().length, 2, "the small file beside a removed file goes too");
});
