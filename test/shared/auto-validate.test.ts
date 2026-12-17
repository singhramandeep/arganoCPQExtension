import { test } from "node:test";
import assert from "node:assert/strict";
import { SerialQueue, autoValidateDecision } from "../../src/shared/auto-validate.ts";
import type { AutoValidateInput } from "../../src/shared/auto-validate.ts";

const base: AutoValidateInput = { enabled: true, inCpqLayout: true, environmentType: "non-prod", hasStoredPassword: true, status: "dirty" };

test("a saved, changed non-prod file with a stored password is validated", () => {
  assert.equal(autoValidateDecision(base), "run");
  assert.equal(autoValidateDecision({ ...base, status: "unknown" }), "run");
  assert.equal(autoValidateDecision({ ...base, status: "failed" }), "run");
});

test("background validation skips instead of asking: unknown environment, prod, no password", () => {
  assert.equal(autoValidateDecision({ ...base, environmentType: null }), "unknown-environment");
  assert.equal(autoValidateDecision({ ...base, environmentType: "prod" }), "prod");
  assert.equal(autoValidateDecision({ ...base, hasStoredPassword: false }), "no-password");
});

test("a file already validated with the same text is not sent again (downloads are recorded clean)", () => {
  assert.equal(autoValidateDecision({ ...base, status: "clean" }), "already-clean");
});

test("the setting and the CPQ folder layout are respected", () => {
  assert.equal(autoValidateDecision({ ...base, enabled: false }), "disabled");
  assert.equal(autoValidateDecision({ ...base, inCpqLayout: false }), "outside-layout");
});

test("the queue runs one job at a time, in order", async () => {
  const queue = new SerialQueue();
  let active = 0;
  let maxActive = 0;
  const order: string[] = [];
  const job = (name: string) => async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 5));
    order.push(name);
    active--;
  };
  for (const name of ["a", "b", "c", "d"]) queue.enqueue(name, job(name));
  await queue.whenIdle();
  assert.equal(maxActive, 1);
  assert.deepEqual(order, ["a", "b", "c", "d"]);
});

test("a key already waiting is queued once, with its latest job", async () => {
  const queue = new SerialQueue();
  const ran: string[] = [];
  queue.enqueue("first", async () => {
    await new Promise((r) => setTimeout(r, 5));
    ran.push("first");
  });
  queue.enqueue("x", async () => void ran.push("x-old"));
  queue.enqueue("x", async () => void ran.push("x-new"));
  await queue.whenIdle();
  assert.deepEqual(ran, ["first", "x-new"]);
});

test("a key saved again while it runs is checked once more afterwards", async () => {
  const queue = new SerialQueue();
  const ran: string[] = [];
  queue.enqueue("x", async () => {
    queue.enqueue("x", async () => void ran.push("second"));
    ran.push("first");
  });
  await queue.whenIdle();
  await queue.whenIdle();
  assert.deepEqual(ran, ["first", "second"]);
});

test("a failing job does not stop the queue", async () => {
  const queue = new SerialQueue();
  const ran: string[] = [];
  queue.enqueue("bad", async () => {
    throw new Error("server down");
  });
  queue.enqueue("good", async () => void ran.push("good"));
  await queue.whenIdle();
  assert.deepEqual(ran, ["good"]);
});
