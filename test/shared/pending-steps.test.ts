import { test } from "node:test";
import assert from "node:assert/strict";
import { breather, withPauses } from "../../src/shared/breathe.ts";
import { clockText } from "../../src/shared/elapsed.ts";
import { parsePendingSteps, stepMarkOf, withoutPending, withPending } from "../../src/shared/pending-steps.ts";

test("a step loses its tick when Run All Steps starts, and gets it back when it finishes", () => {
  const all = ["downloadEnvironment", "analyzeCode"] as const;
  let pending = withPending({}, "Acme/DEV", all);
  const mark = (step: "downloadEnvironment" | "analyzeCode" | "fetchDataTables", running: typeof all | null = all) => stepMarkOf(step, { isFinished: true, pending: pending["Acme/DEV"] ?? [], running });
  assert.deepEqual([mark("downloadEnvironment"), mark("analyzeCode"), mark("fetchDataTables")], ["open", "open", "notInRun"]);
  pending = withoutPending(pending, "Acme/DEV", "downloadEnvironment");
  assert.deepEqual([mark("downloadEnvironment"), mark("analyzeCode")], ["done", "open"]);
  // The run has stopped: the step that did not finish stays open, and the one that was not chosen is as before.
  assert.deepEqual([mark("downloadEnvironment", null), mark("analyzeCode", null), mark("fetchDataTables", null)], ["done", "open", "done"]);
  assert.equal(stepMarkOf("downloadEnvironment", { isFinished: false, pending: [], running: null }), "open");
});

test("a step that succeeds in one environment stays open in the other, unless its environment is not known", () => {
  const pending = withPending(withPending({}, "Acme/DEV", ["analyzeCode"]), "Acme/TEST", ["analyzeCode"]);
  assert.deepEqual(withoutPending(pending, "Acme/DEV", "analyzeCode"), { "Acme/TEST": ["analyzeCode"] });
  assert.deepEqual(withoutPending(pending, "", "analyzeCode"), {});
});

test("saved steps that are not steps are left out", () => {
  assert.deepEqual(parsePendingSteps({ a: ["analyzeCode", "other", 3], b: "x" }), { a: ["analyzeCode"] });
  for (const raw of [undefined, null, [], "x"]) assert.deepEqual(parsePendingSteps(raw), {});
});

test("the clock shows the step and the total only during Run All Steps", () => {
  assert.equal(clockText({ startedAt: 1000 }, 13_900), "12 s");
  assert.equal(clockText({ startedAt: 88_000, number: 3, totalSince: 0 }, 100_000), "Step 3: 12 s · Total: 1 min 40 s");
  assert.equal(clockText({ startedAt: 88_000, totalSince: 0 }, 100_000), "12 s", "between two steps");
});

test("long work lets the seconds tick", async () => {
  const work = (ms: number): void => {
    for (const end = performance.now() + ms; performance.now() < end; );
  };
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 10);
  const pause = breather(50);
  for (let i = 0; i < 40; i++) {
    work(10);
    await pause();
  }
  const steps = function* (): Generator<undefined, string> {
    for (let i = 0; i < 40; i++) {
      work(10);
      yield;
    }
    return "done";
  };
  assert.equal(await withPauses(steps()), "done");
  clearInterval(timer);
  assert.ok(longest > 0 && longest < 500, `stood still for ${Math.round(longest)} ms`);
});
