// The one message about a second folder of an environment that an older version made inside the first.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { output, reset, root, seen } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { tellAboutNestedFolders } = await import("../../src/client/nested-folder-notice.ts");
const service = new EnvironmentService({} as never, output);
const workspace = (globalThis as unknown as { vscodeStub: { workspace: { workspaceFolders: unknown[] } } }).vscodeStub.workspace;
const own = join(root, "own");
const nested = join(own, "Acme", "DEV");

function memory(): { get: (key: string) => unknown; update: (key: string, value: unknown) => Promise<void> } {
  const values = new Map<string, unknown>();
  return { get: (key) => values.get(key), update: async (key, value) => void values.set(key, value) };
}

beforeEach(() => {
  reset();
  rmSync(own, { recursive: true, force: true });
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(own, ".bmlenv.json"), JSON.stringify({ customer: "Acme", environment: "DEV" }));
  workspace.workspaceFolders = [{ uri: { fsPath: own, scheme: "file" } }];
});

test("the message names both folders, comes once, and leaves the folder alone", async () => {
  const state = memory();
  await tellAboutNestedFolders(service, state as never);
  await tellAboutNestedFolders(service, state as never);
  assert.equal(seen.messages.length, 1);
  assert.ok(seen.messages[0]?.includes(own));
  assert.ok(seen.messages[0]?.includes(nested));
  assert.ok(existsSync(nested));
});

test("without a nested folder there is no message", async () => {
  rmSync(join(own, "Acme"), { recursive: true, force: true });
  await tellAboutNestedFolders(service, memory() as never);
  assert.deepEqual(seen.messages, []);
});
