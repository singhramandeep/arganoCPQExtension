import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { EventQueue, MAX_BATCH, MAX_WAITING } from "../../src/shared/event-queue.ts";
import type { ActionEvent } from "../../src/shared/service-contract.ts";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const DAY = 24 * 60 * 60_000;

const event = (at = NOW): ActionEvent => ({
  id: randomUUID(), type: "action", at: new Date(at).toISOString(), action: "argano.bml.save", host: null, customer: null, environment: null,
  scriptName: null, scriptType: null, durationMs: null, result: "done", reason: null, version: "0.1.129", editor: "vscode",
});

test("events of more than 7 days are left out and counted", () => {
  const queue = new EventQueue();
  const recent = event(NOW - 6 * DAY);
  queue.add(event(NOW - 8 * DAY));
  queue.add(recent);
  assert.deepEqual(queue.batch(NOW).map((e) => e.id), [recent.id]);
  assert.equal(queue.dropped, 1);
});

test("the queue has a limit, and the newest events stay", () => {
  const queue = new EventQueue();
  const events = Array.from({ length: MAX_WAITING + 2 }, () => event());
  for (const each of events) queue.add(each);
  assert.equal(queue.size, MAX_WAITING);
  assert.equal(queue.dropped, 2);
  assert.equal(queue.batch(NOW)[0]?.id, events[2]?.id);
});

test("an event that arrives during a call stays for the next one", () => {
  const queue = new EventQueue();
  queue.add(event());
  const batch = queue.batch(NOW);
  const later = event();
  queue.add(later);
  queue.sent(batch, [], 0);
  assert.deepEqual(queue.batch(NOW).map((e) => e.id), [later.id]);
});

test("refused events are not sent again, and the next call says how many were lost", () => {
  const queue = new EventQueue();
  queue.add(event());
  queue.add(event());
  const batch = queue.batch(NOW);
  queue.sent(batch, [{ id: batch[0]?.id ?? "", problem: "invalid" }], 0);
  assert.equal(queue.size, 0);
  assert.equal(queue.dropped, 1);
  queue.sent([], [], 1);
  assert.equal(queue.dropped, 0);
});

test("one event that the service never takes does not hold back the others", () => {
  const queue = new EventQueue();
  const events = Array.from({ length: MAX_BATCH }, () => event());
  for (const each of events) queue.add(each);
  const bad = events[137]?.id;
  const stored: string[] = [];
  for (let call = 0; call < 40 && queue.size > 0; call += 1) {
    const batch = queue.batch(NOW);
    if (batch.some((e) => e.id === bad)) queue.refusedWhole(batch);
    else {
      stored.push(...batch.map((e) => e.id));
      queue.sent(batch, [], 0);
    }
  }
  assert.equal(queue.size, 0);
  assert.equal(stored.length, MAX_BATCH - 1);
  assert.equal(queue.dropped, 1);
});

test("a saved queue is read again, without doubles; a damaged one adds nothing", () => {
  const first = new EventQueue();
  first.add(event());
  first.add(event(NOW - 8 * DAY));
  first.batch(NOW);
  const second = new EventQueue();
  second.addText(first.toText(), NOW);
  second.addText('{"dropped":0,"events":[{"id":"no event"}]}', NOW);
  for (const damaged of ["", "{", "null", "[]", '{"dropped":-4,"events":7}']) second.addText(damaged, NOW);
  assert.equal(second.size, 1);
  assert.equal(second.dropped, 2);
  const third = new EventQueue();
  third.addText(second.toText(), NOW);
  const events = third.size;
  third.addText(second.toText(), NOW);
  assert.equal(third.size, events);
});

test("an event with a field that the contract does not know is not kept", () => {
  const queue = new EventQueue();
  assert.equal(queue.add({ ...event(), code: "x = 1;" } as never), false);
  assert.equal(queue.size, 0);
});
