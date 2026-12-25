import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachRequest } from "../../src/client/request-pool.ts";

const items = Array.from({ length: 12 }, (_, i) => i);
const pause = () => new Promise<void>((done) => setImmediate(done));

test("every item runs once, at most 5 at the same time", async () => {
  const seen: number[] = [];
  let running = 0;
  let most = 0;
  await forEachRequest(items, undefined, async (item) => {
    most = Math.max(most, ++running);
    await pause();
    running--;
    seen.push(item);
  });
  assert.deepEqual(seen.sort((a, b) => a - b), items);
  assert.equal(most, 5);
});

test("a cancel starts no new item, and an error reaches the caller", async () => {
  const controller = new AbortController();
  let started = 0;
  await forEachRequest(items, controller.signal, async () => {
    started++;
    controller.abort();
    await pause();
  });
  assert.equal(started, 1);
  await assert.rejects(forEachRequest(items, undefined, async () => { throw new Error("refused"); }), /refused/);
});
