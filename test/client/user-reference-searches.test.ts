// The shared result of the search for users and groups in scripts: one search at a time, never an older result over a newer one.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { leaksIn } from "../helpers/fake-users-site.ts";
import { output, reset, script, seen, settingsChanged, write } from "../helpers/vscode-stub.ts";
import { groupKey, readGroup } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UserReferenceSearches } = await import("../../src/client/user-reference-searches.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const SALES = groupKey({ company: "_host", variableName: "salesEast" });
const dataWith = (...names: string[]): UsersAndGroups => ({ version: 1, fetchedAt: "2027-01-02T10:00:00Z", fetchedBy: "x", companies: [], users: [], groups: names.map((variableName) => readGroup({ variableName, company: { loginName: "_host" } }, null)!) });

let data: UsersAndGroups | null;
let changed: () => void;
let searches: InstanceType<typeof UserReferenceSearches>;
let events: number;

beforeEach(() => {
  reset();
  data = dataWith("salesEast");
  events = 0;
  const users = { dataOf: () => data, onDidChange: (run: () => void) => ((changed = run), { dispose: () => undefined }) };
  searches = new UserReferenceSearches({ service, users: users as never, output });
  searches.onDidChange(() => void events++);
});

const found = (): number | undefined => {
  const state = searches.stateOf(DEV);
  return state?.status === "found" ? (state.found.groups.get(SALES) ?? []).length : undefined;
};

test("a search gives its result and tells that it started and ended", async () => {
  write(script("alpha", "one"), 'return "salesEast";');
  const done = searches.start(DEV);
  assert.equal(searches.stateOf(DEV)?.status, "searching");
  assert.equal(searches.start(DEV), done, "the same fetch is not searched twice at the same time");
  await done;
  assert.deepEqual([found(), events], [1, 2]);
});

test("the result of an older fetch never replaces that of a newer one", async () => {
  write(script("alpha", "one"), 'return "salesEast";');
  const old = searches.start(DEV);
  data = dataWith("other");
  const now = searches.start(DEV);
  await Promise.all([old, now]);
  assert.equal(found(), 0);
});

test("the result goes with the data, also while the search runs", async () => {
  const running = searches.start(DEV);
  data = null;
  changed();
  await running;
  assert.equal(searches.stateOf(DEV), null);
});

test("references of a process that is not selected any more go at once, also while a search runs", async () => {
  write(script("alpha", "one"), 'return "salesEast";');
  await searches.start(DEV);
  assert.equal(found(), 1);
  const [acme] = service.customers();
  const [dev] = acme.environments;
  await service.saveCustomers([{ ...acme, environments: [{ ...dev, commerceProcesses: dev.commerceProcesses?.filter(({ processVarName }) => processVarName === "gamma") }] }]);
  settingsChanged();
  assert.equal(searches.stateOf(DEV)?.status, "searching", "the old references are not shown meanwhile");
  await searches.start(DEV);
  assert.equal(found(), 0);
  const before = events;
  settingsChanged();
  assert.equal(events, before, "a setting that says nothing about it starts no search");
});

test("a script that cannot be read makes the search fail, without a name in the log", async () => {
  write(script("alpha", "one"), 'return "salesEast";');
  const original = service.selectedProcessesIn;
  Object.assign(service, { selectedProcessesIn: () => { throw new Error("EBUSY"); } });
  await searches.start(DEV);
  Object.assign(service, { selectedProcessesIn: original });
  assert.equal(searches.stateOf(DEV)?.status, "failed");
  assert.match(seen.logs.join("\n"), /The scripts of Acme \/ DEV could not be searched for users and groups: EBUSY/);
  assert.deepEqual(leaksIn(seen.logs.join("\n").replaceAll("Acme", "")), []);
  await searches.start(DEV);
  assert.equal(found(), 1, "and it can be tried again");
});
