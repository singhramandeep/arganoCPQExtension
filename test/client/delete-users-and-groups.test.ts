// Delete Users and Groups Data: asked first, without the Recycle Bin, and only that data.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { env, output, reset, seen, write } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { StepLock } = await import("../../src/client/step-lock.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { deleteUsersAndGroups } = await import("../../src/client/commands/delete-users-and-groups.ts");

const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown>; workspace: { fs: Record<string, unknown> } } }).vscodeStub;
const DEV = { customer: "Acme", environment: "DEV" };
const ROW = { customerName: "Acme", environmentName: "DEV" };
const people = { version: 1 as const, fetchedAt: "2027-01-02T10:00:00Z", fetchedBy: "admin", companies: [], users: [], groups: [] };
const service = new EnvironmentService({} as never, output);

let answer: string | undefined;
let asked: { text: string; detail: string }[];
let users: InstanceType<typeof UsersStore>;
let deps: Parameters<typeof deleteUsersAndGroups>[0];

beforeEach(async () => {
  reset();
  [answer, asked] = [undefined, []];
  stub.window.showWarningMessage = async (text: string, options: { detail: string }) => {
    asked.push({ text, detail: options.detail });
    return answer;
  };
  users = new UsersStore({ service, state: { get: () => undefined, update: async () => undefined } as never, output, readSummary: () => null });
  deps = { service, users, lock: new StepLock(), output };
  await users.save(DEV, people);
});

test("nothing goes without an answer; then only this data goes, without the Recycle Bin", async () => {
  const other = write("metadata/dataTables.json", "{}");
  stub.workspace.fs.delete = async () => assert.fail("this could use the Recycle Bin");
  assert.equal(await deleteUsersAndGroups(deps, ROW), false);
  assert.ok(users.hasFiles(DEV));
  assert.match(asked[0].text, /Acme \/ DEV/);
  assert.match(asked[0].detail, /not go to the Recycle Bin/);
  answer = "Delete";
  assert.equal(await deleteUsersAndGroups(deps, ROW), true);
  assert.equal(existsSync(join(env, "users-and-groups")), false);
  assert.ok(existsSync(other));
});

test("without data, or without a row, there is no question", async () => {
  await users.remove(DEV);
  assert.equal(await deleteUsersAndGroups(deps, ROW), false);
  assert.equal(await deleteUsersAndGroups(deps), false);
  assert.deepEqual(asked, []);
  assert.equal(seen.messages.length, 2);
});

test("a folder that is in use gives an error, not a success", async () => {
  answer = "Delete";
  const stuck = { hasData: () => true, remove: async () => Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) };
  assert.equal(await deleteUsersAndGroups({ ...deps, users: stuck }, ROW), false);
  assert.match(seen.messages.at(-1) ?? "", /could not be deleted/);
  assert.match(seen.logs.at(-1) ?? "", /Acme \/ DEV.*busy/);
});
