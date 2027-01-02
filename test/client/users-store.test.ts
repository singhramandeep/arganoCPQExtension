// The stored CPQ users and groups: what is on disk, what stays in memory for production, and what goes. Made-up users of Acme only.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { env, output, reset, root, seen, settingsChanged, write } from "../helpers/vscode-stub.ts";
import { readUser } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { Customer } from "../../src/shared/environments.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore, keepUsersTidy } = await import("../../src/client/users-store.ts");
const { chosenCompanies, choiceOf, rememberChoice } = await import("../../src/client/users-choices.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const LIVE = { customer: "Acme", environment: "LIVE" };
const liveFolder = join(root, "Acme", "LIVE");
const folder = join(env, "users-and-groups");
const USERS = "users-and-groups/users-and-groups.json";
const CHANGES = "users-and-groups/changes.json";
const NOTHING = { kept: [], data: null };

const service = new EnvironmentService({} as never, output);
const setTypes = (types: Record<string, string>): Promise<void> =>
  service.saveCustomers([{ name: "Acme", environments: Object.entries(types).map(([name, type]) => ({ name, type, url: `https://${name}.example.com`, username: "u" })) }] as Customer[]);

const RAW = { login: "jjones", firstName: "John", lastName: "Jones", email: "john@example.com", phone: "555-0100", fax: "555-0101", billingAddress: { street: "1 Main Street" }, shippingAddress1: "2 Side Street" };
const data = (fetchedAt = new Date().toISOString()): UsersAndGroups => ({ version: 1, fetchedAt, fetchedBy: "admin", companies: [], users: [readUser(RAW, "_host")!], groups: [] });

let saved: Map<string, unknown>;
let store: InstanceType<typeof UsersStore<string>>;
/** As after a restart of VS Code: memory is gone, files and global storage are not. */
const restart = (): void => {
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) };
  store = new UsersStore<string>({ service, state: state as never, output, readSummary: (raw) => (typeof raw === "string" ? raw : null) });
};
const held = (place = DEV): unknown => ({ kept: store.changesOf(place).map(({ summary }) => summary), data: store.dataOf(place) });
const filesIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

beforeEach(async () => {
  reset();
  rmSync(liveFolder, { recursive: true, force: true });
  mkdirSync(liveFolder, { recursive: true });
  await setTypes({ DEV: "non-prod", LIVE: "prod" });
  saved = new Map();
  restart();
});

test("what is saved is there after a restart, without phone and address", async () => {
  assert.deepEqual(held(), NOTHING);
  const first = data();
  await store.save(DEV, first);
  await store.save(DEV, first, "1 added");
  restart();
  assert.deepEqual(held(), { kept: ["1 added"], data: first });
  assert.deepEqual(filesIn(folder), [".gitignore", "changes.json", "users-and-groups.json"]);
  const text = readFileSync(join(env, USERS), "utf8");
  assert.match(text, /john@example\.com/);
  assert.doesNotMatch(text, /555|Street|phone|fax|address/i);
});

test("Git sees no file of the folder", async () => {
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: env, encoding: "utf8" });
  git("init", "-q");
  write("notes.txt", "x");
  await store.save(DEV, data(), "1 added");
  assert.equal(git("status", "--porcelain", "--untracked-files=all").trim(), "?? notes.txt");
});

test("without a .gitignore nothing is written", async () => {
  mkdirSync(join(folder, ".gitignore"), { recursive: true });
  await assert.rejects(store.save(DEV, data(), "1 added"));
  assert.deepEqual(filesIn(folder), [".gitignore"]);
  assert.deepEqual(held(), NOTHING);
});

test("a .gitignore that is missing or was changed is written again", async () => {
  await store.save(DEV, data());
  rmSync(join(folder, ".gitignore"));
  await store.save(DEV, data());
  assert.equal(readFileSync(join(folder, ".gitignore"), "utf8"), "*\n");
  write("users-and-groups/.gitignore", "");
  await store.tidy();
  assert.equal(readFileSync(join(folder, ".gitignore"), "utf8"), "*\n");
});

test("when the data cannot be written, no change is kept either", async () => {
  await store.save(DEV, data(), "first");
  rmSync(join(env, USERS));
  mkdirSync(join(env, USERS, "x"), { recursive: true });
  await assert.rejects(store.save(DEV, data(), "second"));
  assert.deepEqual(store.changesOf(DEV).map(({ summary }) => summary), ["first"]);
});

test("a damaged file is not available, and the log says so without what is in it", async () => {
  await store.save(DEV, data(), "1 added");
  write(USERS, '{"users": [{"login": "jjones", "email": "john@example.com"');
  write(CHANGES, "jjones");
  for (let times = 0; times < 2; times++) assert.deepEqual(held(), NOTHING);
  assert.equal(seen.logs.filter((line) => /damaged/.test(line)).length, 2, "once for each file");
  await store.save(DEV, data(), "2 added");
  assert.equal(seen.logs.filter((line) => /replaced/.test(line)).length, 2);
  assert.deepEqual(store.changesOf(DEV).map(({ summary }) => summary), ["2 added"]);
  assert.doesNotMatch(seen.logs.join("\n"), /jjones|john|Jones/);
});

test("an update changes what is stored now, and does nothing without data", async () => {
  const withLogin = (fetchedBy: string) => (now: UsersAndGroups): UsersAndGroups => ({ ...now, fetchedBy });
  assert.equal(await store.update(DEV, withLogin("x")), null);
  assert.equal(existsSync(folder), false);
  const saving = store.save(DEV, data(), "1 added");
  const updated = await store.update(DEV, withLogin("other"));
  await saving;
  assert.equal(updated?.fetchedBy, "other");
  restart();
  assert.equal(store.dataOf(DEV)?.fetchedBy, "other");
  assert.equal(store.changesOf(DEV).length, 1);
});

test("an update can leave everything as it is, or add a summary with a date of its own", async () => {
  await store.save(DEV, data(), "1 added");
  const before = readFileSync(join(folder, "users-and-groups.json"), "utf8");
  assert.equal(await store.update(DEV, () => null, () => assert.fail("nothing changed")), null);
  assert.equal(readFileSync(join(folder, "users-and-groups.json"), "utf8"), before);
  const date = new Date().toISOString();
  await store.update(DEV, (now) => now, () => ({ date, summary: "1 access change" }));
  assert.deepEqual(store.changesOf(DEV).find((change) => change.date === date)?.summary, "1 access change");
  assert.equal(store.changesOf(DEV).length, 2);
});

test("a fetch gets what is stored when it is saved, so that segments read in between are not lost", async () => {
  await store.save(DEV, data());
  const updating = store.update(DEV, (now) => ({ ...now, fetchedBy: "read in between" }));
  await store.replace(DEV, (before) => ({ data: { ...data(), fetchedBy: `after ${before?.fetchedBy}` }, summary: "1 added" }));
  await updating;
  assert.equal(store.dataOf(DEV)?.fetchedBy, "after read in between");
  assert.equal(store.changesOf(DEV).length, 1);
});

test("the changes of another site go with its data", async () => {
  await store.save(DEV, { ...data(), site: "https://old.example.com" }, "1 added");
  await store.save(DEV, { ...data(), site: "https://dev.example.com" });
  assert.deepEqual(store.changesOf(DEV), []);
});

test("the choices of the step are kept for each environment until it is deleted", async () => {
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) } as never;
  await rememberChoice(state, DEV, { isNoticeSeen: true });
  await rememberChoice(state, DEV, { site: "https://dev.example.com", companies: ["_host", "globex"] });
  assert.deepEqual(choiceOf(state, DEV), { isNoticeSeen: true, site: "https://dev.example.com", companies: ["_host", "globex"] });
  assert.deepEqual(chosenCompanies(state, DEV, "https://dev.example.com"), ["_host", "globex"]);
  assert.equal(chosenCompanies(state, DEV, "https://new.example.com"), null, "logins of another site say nothing about this one");
  assert.deepEqual(choiceOf(state, LIVE), {});
  await store.forget(DEV);
  assert.deepEqual(choiceOf(state, DEV), {});
  saved.set("argano.bml.usersStep", "damaged");
  assert.deepEqual(choiceOf(state, DEV), {});
});

test("changes older than 90 days leave the disk without a fetch", async () => {
  await store.save(DEV, data(new Date(Date.now() - 91 * 86_400_000).toISOString()));
  write(CHANGES, JSON.stringify({ version: 1, changes: [{ date: "2020-01-01T00:00:00Z", summary: "old" }] }));
  assert.deepEqual(store.changesOf(DEV), []);
  await store.tidy();
  assert.doesNotMatch(readFileSync(join(env, CHANGES), "utf8"), /old/);
});

test("production stays in memory until VS Code closes", async () => {
  const users = data();
  await store.save(LIVE, users, "1 added");
  assert.deepEqual(held(LIVE), { kept: ["1 added"], data: users });
  assert.deepEqual(filesIn(liveFolder), []);
  assert.equal(store.hasData(LIVE), true);
  assert.equal(store.hasFiles(LIVE), false);
  restart();
  assert.deepEqual(held(LIVE), NOTHING);
});

test("the tick keeps production on disk; without it the folder goes at once, and this session keeps the data", async () => {
  const users = data();
  await store.save(LIVE, users, "1 added");
  assert.equal(store.keepsProduction(LIVE), false);
  await store.setKeepProduction(LIVE, true);
  restart();
  assert.equal(store.keepsProduction(LIVE), true);
  assert.deepEqual(held(LIVE), { kept: ["1 added"], data: users });
  await store.setKeepProduction(LIVE, false);
  assert.deepEqual(filesIn(liveFolder), []);
  assert.deepEqual(held(LIVE), { kept: ["1 added"], data: users });
  restart();
  assert.deepEqual(held(LIVE), NOTHING);
});

test("the tick is not kept when the files could not be written, and one choice tells once", async () => {
  await store.save(LIVE, data());
  mkdirSync(join(liveFolder, "users-and-groups", ".gitignore"), { recursive: true });
  await assert.rejects(store.setKeepProduction(LIVE, true));
  assert.equal(store.keepsProduction(LIVE), false);
  assert.ok(store.dataOf(LIVE));
  rmSync(join(liveFolder, "users-and-groups"), { recursive: true });
  let fired = 0;
  store.onDidChange(() => void fired++);
  await store.setKeepProduction(LIVE, true);
  assert.equal(fired, 1);
});

test("users in memory go when their environment leaves the settings", async () => {
  await store.save(LIVE, data());
  await setTypes({ DEV: "non-prod" });
  await store.tidy();
  await setTypes({ DEV: "non-prod", LIVE: "prod" });
  assert.equal(store.dataOf(LIVE), null);
});

test("an environment that becomes production loses its folder at once, also when it was production with the tick before", async () => {
  const subscriptions: { dispose(): void }[] = [];
  await setTypes({ DEV: "prod" });
  await store.setKeepProduction(DEV, true);
  await setTypes({ DEV: "non-prod" });
  await keepUsersTidy({ subscriptions } as never, store, output);
  await store.save(DEV, data(), "1 added");
  assert.ok(existsSync(folder));
  await setTypes({ DEV: "prod" });
  settingsChanged();
  await store.settled();
  assert.equal(existsSync(folder), false);
  assert.equal(store.keepsProduction(DEV), false);
  for (const subscription of subscriptions) subscription.dispose();
});

test("an environment that became production while a fetch ran is not written", async () => {
  await setTypes({ DEV: "prod" });
  await store.save(DEV, data());
  assert.equal(existsSync(folder), false);
  await setTypes({});
  await assert.rejects(store.save(DEV, data()), /not in the settings/);
});

test("production that became another environment is written with the next save, with its changes", async () => {
  await store.save(LIVE, data(), "1 added");
  await setTypes({ LIVE: "non-prod" });
  await store.save(LIVE, data());
  restart();
  assert.deepEqual(store.changesOf(LIVE).map(({ summary }) => summary), ["1 added"]);
});

test("remove takes data, changes and files of one environment; forget leaves the files", async () => {
  await store.save(DEV, data(), "1 added");
  await store.save(LIVE, data());
  let fired = 0;
  store.onDidChange(() => void fired++);
  await store.remove(DEV);
  assert.deepEqual(held(), NOTHING);
  assert.equal(existsSync(folder), false);
  assert.equal(fired, 1);
  assert.ok(store.dataOf(LIVE));
  await store.setKeepProduction(LIVE, true);
  await store.forget(LIVE);
  assert.equal(store.keepsProduction(LIVE), false);
  assert.equal(store.dataOf(LIVE), null);
  assert.equal(store.hasFiles(LIVE), true);
});
