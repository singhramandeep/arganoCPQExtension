import { test } from "node:test";
import assert from "node:assert/strict";
import { canRunCommerceOperation, COMMERCE_OPERATIONS, deploymentKey, lastDeploymentText, lastDeploymentTooltip, parseLastDeployments, withTaskState } from "../../src/shared/commerce-operations.ts";
import type { LastDeployment } from "../../src/shared/commerce-operations.ts";

const NOW = new Date(2026, 11, 26, 15, 0).getTime();
const START = new Date(2026, 11, 24, 14, 26).getTime();
const started: LastDeployment = { taskId: 7, startedAt: START, outcome: "running" };

test("commerce operations never run on production, and use the categories of the Deployment Center", () => {
  assert.equal(canRunCommerceOperation("prod"), false);
  assert.equal(canRunCommerceOperation("non-prod"), true);
  assert.equal(canRunCommerceOperation(undefined as never), false, "an unknown type is not taken as a test site");
  assert.deepEqual(Object.values(COMMERCE_OPERATIONS).map((o) => o.category), ["DEPLOY_PROCESS", "REPOPULATE_COLUMN_DATA"]);
});

test("the question before a deployment says what goes live and what does not", () => {
  const { question, detail } = COMMERCE_OPERATIONS.deploy;
  assert.equal(question("oraclecpqo", "Acme / DEV"), "Deploy the whole commerce process oraclecpqo on Acme / DEV?");
  assert.match(detail, /the changes of other people/);
  assert.match(detail, /not saved to CPQ are not included/);
});

test("the duration comes only from clear start and end times of CPQ", () => {
  const seen = new Date(2026, 11, 24, 14, 33).getTime();
  const state = (from: string | null, to: string | null) => withTaskState(started, { outcome: "succeeded", started: from, ended: to }, seen, true);
  assert.deepEqual(state("12/24/2026 2:26 PM", "12/24/2026 2:32 PM"), { taskId: 7, startedAt: START, outcome: "succeeded", endedAt: seen, durationMs: 360_000 });
  for (const [from, to] of [[null, "12/24/2026 2:32 PM"], ["12/24/2026 2:26 PM", null], ["12/24/2026 2:32 PM", "12/24/2026 2:26 PM"], ["12/24/2026", "12/25/2026"], ["01/01/2026 1:00 PM", "12/24/2026 2:32 PM"]]) {
    assert.equal(state(from, to).durationMs, undefined, `${from} to ${to}`);
  }
});

test("a deployment that was not watched to its end gets the date of CPQ", () => {
  const read = withTaskState(started, { outcome: "failed", started: null, ended: "12/24/2026 2:32 PM" }, NOW, false);
  assert.equal(read.endedAt, new Date(2026, 11, 24, 14, 32).getTime());
  assert.equal(withTaskState(started, { outcome: "succeeded", started: null, ended: "?" }, NOW, false).endedAt, START, "not the time of the fetch");
  assert.deepEqual(withTaskState({ ...started, endedAt: 1, durationMs: 2 }, { outcome: "waiting", started: null, ended: null }, NOW, false), { taskId: 7, startedAt: START, outcome: "waiting" });
});

test("the row says that only deployments from here are known", () => {
  const endedAt = new Date(2026, 11, 24, 14, 32).getTime();
  assert.equal(lastDeploymentText({ ...started, outcome: "succeeded", endedAt, durationMs: 360_000 }, NOW), "deployed from here 24 Dec 14:32, 6 min");
  assert.equal(lastDeploymentText({ ...started, outcome: "succeeded", endedAt }, NOW), "deployed from here 24 Dec 14:32");
  assert.equal(lastDeploymentText({ ...started, outcome: "succeeded", endedAt, durationMs: 4_000 }, NOW), "deployed from here 24 Dec 14:32, 4 s");
  assert.equal(lastDeploymentText({ ...started, outcome: "succeeded", endedAt, durationMs: 5_400_000 }, NOW), "deployed from here 24 Dec 14:32, 1 h 30 min");
  assert.equal(lastDeploymentText({ ...started, outcome: "failed", endedAt }, NOW), "deployment from here failed 24 Dec 14:32");
  assert.equal(lastDeploymentText(started, NOW), "deployment from here started 24 Dec 14:26");
  assert.match(lastDeploymentTooltip(started, NOW), /result not known yet.*\nTask number: 7\n.*\nDeployments that were made on the CPQ site or by other people are not shown here\./s);
});

test("what is stored is read back, and damaged entries are dropped", () => {
  const site = (name: string, url = "https://dev.example.com") => ({ name, url });
  const key = deploymentKey("Acme", site("DEV"), "alpha");
  assert.notEqual(deploymentKey("A/B", site("C"), "p"), deploymentKey("A", site("B/C"), "p"));
  assert.notEqual(deploymentKey("Acme", site("DEV", "https://other.example.com"), "alpha"), key, "another site has other deployments");
  assert.deepEqual(parseLastDeployments({ [key]: started, a: null, b: { taskId: "7" }, c: { ...started, outcome: "great" } }), { [key]: started });
  for (const bad of [undefined, null, [], "x"]) assert.deepEqual(parseLastDeployments(bad), {});
});
