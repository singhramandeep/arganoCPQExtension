// The step Get Users and Groups against a made-up CPQ site: what it asks, what it stores, and what the user reads when it fails.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { FakeUsersSite, leaksIn } from "../helpers/fake-users-site.ts";
import type { Override, Sent } from "../helpers/fake-users-site.ts";
import { env, output, preselected, reset, root, seen } from "../helpers/vscode-stub.ts";
import { ALL_SETUP_ACTIONS, USERS_STEP } from "../../src/shared/environment-setup.ts";
import { readUserChanges } from "../../src/shared/user-changes.ts";
import type { UserChanges } from "../../src/shared/user-changes.ts";
import type { Customer } from "../../src/shared/environments.ts";
import type { StepOptions } from "../../src/client/step-lock.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { getUsersAndGroupsCommand, onDidFindUserChanges } = await import("../../src/client/commands/get-users-and-groups.ts");
const { onDidFetch } = await import("../../src/client/environment-fetch.ts");
const { runAllSteps } = await import("../../src/client/run-all-steps.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const LIVE = { customer: "Acme", environment: "LIVE" };
/** As a row of the Explorer gives it. */
const LIVE_ROW = { customerName: "Acme", environmentName: "LIVE" };
const liveFolder = join(root, "Acme", "LIVE", "users-and-groups");
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const realFetch = globalThis.fetch;

type Item = { label: string; picked?: boolean };
interface Question {
  title: string;
  items: Item[];
}
let site: FakeUsersSite;
let saved: Map<string, unknown>;
let users: InstanceType<typeof UsersStore<UserChanges>>;
let questions: Question[];
let notices: string[];
/** What the user ticks in each list; null is Escape. Without an answer the ticks stay as they are. */
let pick: (title: string, items: Item[]) => Item[] | null;
let typed: string | undefined;
let notice: string | undefined;
let found: unknown[];
let fetched: string[];

const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) } as never;
const setUrl = (url: string, more: object = {}): Promise<void> =>
  service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url, username: "extension.login", restVersion: 19, ...more }, { name: "LIVE", type: "prod", url: "https://live.example.com", username: "extension.login", restVersion: 19 }] }] as Customer[]);
const run = (source: unknown = preselected, options?: StepOptions): Promise<boolean> => getUsersAndGroupsCommand({ service, output, users, state }, source, options);
const last = (): string => seen.messages.at(-1) ?? "";
const refuse = (path: RegExp, status: number) => (site.override = ({ path: asked }: Sent): Override => (path.test(asked) ? { status } : undefined));
const everyCompany = (_title: string, items: Item[]): Item[] => items;
const noLeak = (): void => assert.deepEqual(leaksIn([...seen.logs, ...seen.messages].join("\n").replace(/https:\/\/[\w.]+/g, "").replace(/\bAcme\b/g, "")), []);

onDidFindUserChanges((place) => void found.push(place));
onDidFetch(({ step }) => void fetched.push(step));

beforeEach(async () => {
  reset();
  rmSync(liveFolder, { recursive: true, force: true });
  mkdirSync(join(root, "Acme", "LIVE"), { recursive: true });
  Object.assign(stub, original);
  await setUrl("https://dev.example.com");
  site = new FakeUsersSite();
  globalThis.fetch = site.fetch as typeof fetch;
  saved = new Map();
  users = new UsersStore<UserChanges>({ service, state, output, readSummary: readUserChanges });
  [questions, notices, typed, notice, found, fetched] = [[], [], "", "Continue", [], []];
  pick = (_title, items) => items.filter((item) => item.picked === true);
  stub.showQuickPick = async (items: Item[], { title }: { title: string }) => (questions.push({ title, items }), pick(title, items) ?? undefined);
  stub.showInputBox = async (options: { prompt: string; value?: string }) => (questions.push({ title: options.prompt, items: [{ label: options.value ?? "" }] }), typed);
  stub.showWarningMessage = async (text: string, options?: { modal?: boolean; detail?: string }) => {
    if (options?.modal !== true) return void seen.messages.push(text);
    notices.push(`${text}\n${options.detail}`);
    return notice;
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the first fetch stores the own site only, tells the numbers and says nothing about changes", async () => {
  assert.equal(await run(), true, last());
  const data = users.dataOf(DEV);
  assert.deepEqual(data?.companies, [{ login: "_host", name: "Acme", isHost: true }]);
  assert.deepEqual([data?.users.length, data?.groups.length, data?.fetchedBy, data?.site], [3, 2, "extension.login", "https://dev.example.com"]);
  assert.deepEqual(data?.users.find(({ login }) => login === "jjones")?.groups?.map(({ variableName }) => variableName), ["salesEast"]);
  assert.match(last(), /^Got 3 users and 2 user groups of Acme \/ DEV\.$/);
  assert.deepEqual([users.changesOf(DEV), found, fetched], [[], [], [USERS_STEP]]);
  noLeak();
});

test("the notice comes before the first request, once for each environment, and stopping there asks CPQ nothing", async () => {
  notice = undefined;
  assert.equal(await run(), false);
  assert.deepEqual([site.sent.length, existsSync(join(env, "users-and-groups"))], [0, false]);
  assert.match(notices[0], /personal data[\s\S]*Git ignores[\s\S]*OneDrive[\s\S]*memory until you close/);
  notice = "Continue";
  await run();
  await run();
  assert.equal(notices.length, 2);
  await run(LIVE_ROW);
  assert.equal(notices.length, 3);
});

test("the own site is ticked the first time, and the choice of companies is remembered for the environment", async () => {
  pick = everyCompany;
  await run();
  assert.deepEqual(questions[0].items.map(({ label, picked }) => [label, picked]), [["Acme", true], ["Globex (globex)", false]]);
  assert.equal(users.dataOf(DEV)?.users.length, 4);
  await run();
  assert.deepEqual(questions[1].items.map(({ picked }) => picked), [true, true]);
});

test("closing the choice of companies, or choosing none, changes nothing", async () => {
  for (const answer of [null, []]) {
    pick = () => answer;
    assert.equal(await run(), false);
  }
  assert.deepEqual([users.dataOf(DEV), fetched, seen.messages], [null, [], []]);
});

test("when the companies cannot be listed, their login names are typed, and the own site is still asked for its login", async () => {
  refuse(/^\/companies$/, 403);
  typed = "globex; acmehost";
  assert.equal(await run(), true, last());
  assert.match(questions[0].title, /HTTP 403/);
  assert.deepEqual(users.dataOf(DEV)?.companies.map(({ login, name }) => [login, name]), [["_host", "Acme"], ["globex", null]]);
  assert.equal(users.dataOf(DEV)?.users.length, 4);
  await run();
  assert.equal(questions[1].items[0].label, "globex, acmehost");
  typed = undefined;
  assert.equal(await run(), false);
});

test("a later fetch stores what changed, tells the totals and says that there is something to show", async () => {
  await run();
  site.users._host.pop();
  site.groups[0].members.push("msmith");
  assert.equal(await run(), true, last());
  assert.equal(users.changesOf(DEV).length, 1);
  assert.match(last(), /^Got 2 users and 2 user groups of Acme \/ DEV\. .*removed/);
  assert.deepEqual(found, [DEV]);
  noLeak();
});

test("without a change the message says so, and nothing is added to the changes", async () => {
  await run();
  await run();
  assert.match(last(), /No changes\./);
  assert.deepEqual([users.changesOf(DEV), found], [[], []]);
});

test("another CPQ login is told before the totals", async () => {
  await run();
  await setUrl("https://dev.example.com", { username: "other.login" });
  site.users._host.pop();
  await run();
  assert.match(last(), /login[^.]*\. .*removed/i);
  assert.equal(users.changesOf(DEV)[0]?.summary.isOtherLogin, true);
});

test("when the address is another site, nothing is compared and the companies are chosen again", async () => {
  pick = everyCompany;
  await run();
  site.users._host.pop();
  await run();
  assert.equal(users.changesOf(DEV).length, 1);
  await setUrl("https://new.example.com");
  site.users._host.pop();
  await run();
  assert.match(last(), /not the one of the last fetch, so nothing was compared/);
  assert.deepEqual(users.changesOf(DEV), []);
  assert.deepEqual(questions.at(-1)?.items.map(({ picked }) => picked), [true, false]);
});

test("segments that were read stay after a fetch, with their date", async () => {
  await run();
  const access = { readAt: "2026-12-31T10:00:00.000Z", segments: [] };
  await users.update(DEV, (now) => ({ ...now, groups: now.groups.map((group) => (group.variableName === "salesEast" ? { ...group, access } : group)) }));
  await run();
  assert.deepEqual(users.dataOf(DEV)?.groups.map((group) => group.access), [access, null]);
});

for (const [what, path, status, expected] of [
  ["the users of a partner", /^\/companies\/globex\/users/, 500, /^Get Users and Groups failed: The users of a partner organization \(company 2 of 2\) could not be read: .*HTTP 500.* No files were changed\.$/],
  ["the users, which the login may not read", /^\/companies\/_host\/users/, 403, /failed: This CPQ login may not read users \(HTTP 403, for the users of the own site\)\. No files were changed\.$/],
  ["the groups, which the login may not read", /^\/groups/, 403, /failed: This CPQ login may not read groups \(HTTP 403, for the user groups\)\. No files were changed\.$/],
  ["the companies, because of the password", /^\/companies$/, 401, /failed: The companies could not be read: .*HTTP 401.* No files were changed\.$/],
] as const) {
  test(`when CPQ does not give ${what}, the message says so and everything stays as it was`, async () => {
    pick = everyCompany;
    await run();
    const before = users.dataOf(DEV);
    site.users._host.pop();
    fetched = [];
    refuse(path, status);
    assert.equal(await run(), false);
    assert.match(last(), expected);
    assert.deepEqual(users.dataOf(DEV), before);
    assert.deepEqual([users.changesOf(DEV), found, fetched], [[], [], []]);
    noLeak();
  });
}

test("when the files cannot be written, the message does not claim that something was saved", async () => {
  mkdirSync(join(env, "users-and-groups", ".gitignore"), { recursive: true });
  assert.equal(await run(), false);
  assert.match(last(), /failed: .* No files were changed\.$/);
  assert.equal(users.dataOf(DEV), null);
});

test("a cancel changes nothing", async () => {
  site.override = ({ path }) => void (/users/.test(path) && seen.cancel?.());
  assert.equal(await run(), false);
  assert.equal(last(), "Get Users and Groups was cancelled. No files were changed.");
  assert.equal(users.dataOf(DEV), null);
});

test("production stays in memory without the tick, goes to disk with it, and leaves the disk when it is taken away", async () => {
  const tick = (isSet: boolean) => (title: string, items: Item[]): Item[] => (title.startsWith("Production") ? (isSet ? items : []) : items.slice(0, 1));
  pick = tick(false);
  assert.equal(await run(LIVE_ROW), true, last());
  assert.deepEqual([users.dataOf(LIVE)?.users.length, existsSync(liveFolder)], [3, false]);
  pick = tick(true);
  await run(LIVE_ROW);
  assert.equal(existsSync(liveFolder), true);
  refuse(/./, 500);
  pick = (title, items) => (assert.ok(!title.startsWith("Production") || items[0].picked), []);
  await run(LIVE_ROW);
  assert.equal(existsSync(liveFolder), false, "at once, also when the fetch fails");
  assert.equal(users.dataOf(LIVE)?.users.length, 3);
  pick = () => null;
  assert.equal(await run(LIVE_ROW), false);
});

test("an environment that is not production has no question about it", async () => {
  await run();
  assert.deepEqual(questions.map(({ title }) => title), ["Companies to include"]);
});

// ---- Run All Steps ----

async function runAll(row: "DEV" | "LIVE" = "DEV"): Promise<{ step: string; options: StepOptions }[]> {
  const ran: { step: string; options: StepOptions }[] = [];
  const runStep = async (step: string, options: StepOptions): Promise<boolean> => (ran.push({ step, options }), true);
  await runAllSteps({ service, output, state, lock: { show: () => undefined }, runStep }, "Acme", service.findEnvironment("Acme", row)!.environment);
  return ran;
}
const onlyUsers = (title: string, items: Item[]): Item[] => (title.startsWith("Run All Steps") ? items.filter(({ label }) => label.includes("Get Users and Groups")) : items);

test("Run All Steps does not tick the step the first time, and asks all its questions before it starts", async () => {
  pick = onlyUsers;
  const ran = await runAll("LIVE");
  assert.deepEqual(questions[0].items.filter(({ picked }) => picked !== true).map(({ label }) => label), [`Step ${ALL_SETUP_ACTIONS.length}: Get Users and Groups`]);
  assert.equal(notices.length, 1);
  assert.deepEqual(ran.map(({ step, options }) => [step, options.keepProductionUsers, options.companies]), [[USERS_STEP, true, ["_host", "globex"]]]);
  const asked = questions.length;
  assert.equal(await run(LIVE_ROW, ran[0].options), true, last());
  assert.deepEqual([questions.length, notices.length, existsSync(liveFolder)], [asked, 1, true]);
});

test("Run All Steps takes the companies of the last time without a question", async () => {
  pick = onlyUsers;
  await run();
  const ran = await runAll();
  assert.equal(ran[0].options.companies, "last");
  assert.deepEqual(questions.slice(1).map(({ title }) => title.split(":")[0]), ["Run All Steps"]);
  assert.equal(await run(preselected, ran[0].options), true, last());
  assert.equal(users.dataOf(DEV)?.companies.length, 2);
});

test("Run All Steps stops when the user stops, and goes on without this step when CPQ does not answer", async () => {
  pick = onlyUsers;
  notice = undefined;
  assert.deepEqual(await runAll(), []);
  assert.deepEqual(seen.messages, []);
  notice = "Continue";
  refuse(/^\/companies/, 503);
  assert.deepEqual(await runAll(), []);
  assert.match(last(), /Get Users and Groups did not finish/);
});
