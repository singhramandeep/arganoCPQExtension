// Export... on the Users and Groups page (decision 42 and acceptance O of the users and groups). Everybody is made up.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { output, reset, root, seen } from "../helpers/vscode-stub.ts";
import type { Customer } from "../../src/shared/environments.ts";
import { linkGroups, readGroup, readUser } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { changesBetween, readUserChanges } from "../../src/shared/user-changes.ts";
import type { UserChanges } from "../../src/shared/user-changes.ts";
import { parseCsv } from "../../src/shared/xlsx-writer.ts";
import { extractZip } from "../../src/shared/zip.ts";
import type { UsersPageDraw } from "../../src/client/webviews/users-and-groups-html.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { UserReferenceSearches } = await import("../../src/client/user-reference-searches.ts");
const { UserPages } = await import("../../src/client/commands/users-and-groups.ts");
const { StepLock } = await import("../../src/client/step-lock.ts");
const { recordActivityWith } = await import("../../src/client/action-scope.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown>; workspace: { fs: Record<string, unknown> } } }).vscodeStub;
const original = { ...stub.window };
const realWrite = stub.workspace.fs.writeFile;
const FOLDER = join(root, "chosen");
const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });

let store: InstanceType<typeof UsersStore<UserChanges>>;
let pages: InstanceType<typeof UserPages>;
/** What the user answers, and what the save dialog offered. */
let format: string | undefined;
let target: string | undefined;
let offered: { defaultUri: { fsPath: string }; filters: object }[];
let buttons: unknown[];
let records: { action: string; text: string }[];

const person = (login: string, type: string, more: object = {}): object => ({ login, firstName: "F", lastName: login, email: `${login}@acme.example.com`, type: coded(type, type), status: coded(1, "Active"), groups: { items: [] }, ...more });
function dataOf(people: object[], fetchedAt = "2027-01-01T10:00:00.000Z"): UsersAndGroups {
  const groups = [["sales", "Sales"], ["service", "Service"]].map(([variableName, label]) => readGroup({ variableName, label, type: coded(0, "Sales"), status: coded(1, "Active"), company: { loginName: "_host" } }, null)!);
  return { version: 1, fetchedAt, fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users: linkGroups(people.map((raw) => readUser(raw, "_host")!), groups), groups };
}
async function open(data: UsersAndGroups | null, tab: "users" | "groups" | "changes" = "users"): Promise<(message: unknown) => Promise<void>> {
  if (data !== null) await store.save(DEV, data);
  await pages.show({ customerName: "Acme", environmentName: "DEV", target: { tab } });
  const { send } = seen.pages.at(-1)!;
  await send({ type: "ready" });
  return send;
}
const parts = (): Record<string, string> => seen.pages.at(-1)!.posted.filter((message): message is UsersPageDraw => (message as UsersPageDraw).type === "draw").at(-1)!.parts;
const csv = (): string[][] => parseCsv(readFileSync(target!, "utf8"));
const column = (title: string): string[] => csv().slice(1).map((row) => row[csv()[0].indexOf(title)]);

beforeEach(async () => {
  reset();
  [format, target, offered, buttons, records] = ["CSV", join(FOLDER, "file.csv"), [], [], []];
  Object.assign(stub.window, original, {
    showQuickPick: async (items: { label: string }[]) => items.find(({ label }) => label === format),
    showSaveDialog: async (options: (typeof offered)[number]) => {
      offered.push(options);
      return target === undefined ? undefined : { fsPath: target };
    },
    showInformationMessage: async (text: string, ...rest: unknown[]) => {
      seen.messages.push(text);
      buttons.push(...rest);
      return rest[0];
    },
  });
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]);
  const state = { get: () => undefined, update: async () => undefined } as never;
  store = new UsersStore<UserChanges>({ service, state, output, readSummary: readUserChanges });
  pages = new UserPages({ service, users: store, references: new UserReferenceSearches({ service, users: store, output }), lock: new StepLock(), output });
  recordActivityWith({ started: () => undefined, ended: (action) => void records.push({ action: action.action, text: JSON.stringify(action) }), generated: () => undefined, assisted: () => undefined });
});
afterEach(async () => {
  recordActivityWith(null);
  pages.dispose();
  stub.workspace.fs.writeFile = realWrite;
  await store.settled();
});

test("the filtered users are saved, all of them and in the order of the table", async () => {
  const many = Array.from({ length: 250 }, (_, i) => person(`agent${i}`, "SalesAgent"));
  const send = await open(dataOf([...many, person("full", "FullAccess")]));
  assert.match(parts()["users-table"], /data-act="export" data-list="users"/);
  await send({ type: "filter", list: "users", filters: { type: "SalesAgent" } });
  await send({ type: "sort", list: "users", column: "name" });
  await send({ type: "export", list: "users" });
  assert.equal(column("Login").length, 250);
  assert.deepEqual(column("Login").slice(0, 2), ["agent249", "agent248"]);
  assert.deepEqual(new Set(column("Type")), new Set(["SalesAgent"]));
  assert.match(offered[0].defaultUri.fsPath, /Downloads[\\/]Acme - DEV users 2027-01-01 \d\d-\d\d\.csv$/);
  assert.deepEqual(offered[0].filters, { CSV: ["csv"] });
});

test("the filtered groups are saved as Excel", async () => {
  [format, target] = ["Excel", join(FOLDER, "groups.xlsx")];
  const send = await open(dataOf([]), "groups");
  assert.match(parts()["groups-table"], /data-act="export" data-list="groups"/);
  await send({ type: "filter", list: "groups", filters: { text: "serv" } });
  await send({ type: "export", list: "groups" });
  const sheet = new TextDecoder().decode(extractZip(readFileSync(target!)).find(({ path }) => path.endsWith("sheet1.xml"))!.data);
  assert.match(sheet, />service</);
  assert.doesNotMatch(sheet, />sales</);
  assert.deepEqual(offered[0].filters, { Excel: ["xlsx"] });
});

test("the chosen summary of changes is saved, and not the newest", async () => {
  const [first, second, third] = [dataOf([]), dataOf([person("ann", "A")], "2027-01-01T11:00:00.000Z"), dataOf([], "2027-01-01T12:00:00.000Z")];
  await store.save(DEV, second, changesBetween(first, second)!);
  await store.save(DEV, third, changesBetween(second, third)!);
  const send = await open(null, "changes");
  assert.match(parts()["changes-list"], /data-act="export" data-list="changes"/);
  await send({ type: "export", list: "changes" });
  assert.deepEqual(column("Change"), ["User removed"]);
  await send({ type: "chooseChanges", date: second.fetchedAt });
  await send({ type: "export", list: "changes" });
  assert.deepEqual(column("Change"), ["User added"]);
});

test("the message says that it is personal data, and neither it nor a log or record has a user or the file", async () => {
  target = join(FOLDER, "ann-secret.csv");
  const send = await open(dataOf([person("ann", "A")]));
  await send({ type: "export", list: "users" });
  assert.deepEqual(seen.messages, ["Saved 1 user of Acme / DEV. The file holds personal data, so be careful where you keep it and who gets it."]);
  assert.deepEqual(buttons, ["Show in Folder"]);
  assert.equal(seen.commands.at(-1)![0], "revealFileInOS");
  assert.deepEqual(records.map(({ action }) => action), ["users.export"]);
  assert.doesNotMatch(JSON.stringify([records, seen.logs]), /ann|chosen|Downloads/);
});

test("nothing is written without a format or a place", async () => {
  const send = await open(dataOf([person("ann", "A")]));
  format = undefined;
  await send({ type: "export", list: "users" });
  assert.equal(offered.length, 0);
  [format, target] = ["CSV", undefined];
  await send({ type: "export", list: "users" });
  assert.deepEqual([offered.length, seen.messages], [1, []]);
});

test("a file that cannot be written is told without the file and without what the error says", async () => {
  const send = await open(dataOf([person("ann", "A")]));
  stub.workspace.fs.writeFile = async () => {
    throw Object.assign(new Error("EBUSY: C:\\chosen\\ann.csv"), { code: "EBUSY" });
  };
  await send({ type: "export", list: "users" });
  assert.match(seen.messages.at(-1)!, /could not be saved/);
  assert.match(seen.logs.at(-1)!, /Acme \/ DEV.*EBUSY/);
  assert.doesNotMatch(JSON.stringify([seen.messages, seen.logs, records]), /ann|chosen/);
});

test("nothing to export: no button, no question and no file", async () => {
  const send = await open(dataOf([person("ann", "A")]));
  target = join(FOLDER, "never.csv");
  await send({ type: "filter", list: "users", filters: { text: "nobody" } });
  assert.doesNotMatch(parts()["users-table"], /data-act="export"/);
  await send({ type: "export", list: "users" });
  await send({ type: "export", list: "changes" });
  await send({ type: "export", list: "other" });
  assert.deepEqual([offered.length, existsSync(target), seen.messages], [0, false, ["There is nothing to export.", "There is nothing to export."]]);
});

test("names that look like a formula or a tag are plain text in the file", async () => {
  const send = await open(dataOf([person("=1+1", "<b>x</b>", { jobTitle: "\t@SUM(A1)" })]));
  await send({ type: "export", list: "users" });
  assert.deepEqual([column("Login"), column("Type"), column("Job title")], [["'=1+1"], ["<b>x</b>"], ["'\t'@SUM(A1)"]]);
  assert.deepEqual(readdirSync(FOLDER).includes("file.csv"), true);
});
