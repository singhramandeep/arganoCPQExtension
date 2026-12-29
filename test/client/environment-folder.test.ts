// Where an environment's folder is: the one place that every command asks.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env, output, reset, root, write } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const service = new EnvironmentService({} as never, output);
const workspace = (globalThis as unknown as { vscodeStub: { workspace: { workspaceFolders: unknown[] } } }).vscodeStub.workspace;
const openFolder = (path: string): void => void (workspace.workspaceFolders = [{ uri: { fsPath: path, scheme: "file" } }]);

const LIBRARY = "developerTools/bmlLibrary/calc/calc.bml";
const moved = join(root, "moved", "copy");
function marker(folder: string, customer: string, environment: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, ".bmlenv.json"), JSON.stringify({ customer, environment }));
}

beforeEach(() => {
  reset();
  rmSync(join(root, "moved"), { recursive: true, force: true });
  openFolder(root);
});

test("without a marker file, the folder is <customer>/<environment> in the open folder", () => {
  assert.equal(service.folderOf(write(LIBRARY, "")), env);
  assert.equal(service.environmentFolder("Acme", "DEV"), env);
  assert.equal(service.folderOf(join(root, "Acme", "scratch.bml")), null);
});

test("the nearest marker file wins, wherever its folder is", () => {
  marker(moved, "Acme", "DEV");
  assert.equal(service.folderOf(join(moved, LIBRARY)), moved);
});

test("the environment is found when only its own folder, or a folder inside it, is open", () => {
  marker(moved, "Acme", "DEV");
  for (const opened of [moved, dirname(join(moved, LIBRARY))]) {
    openFolder(opened);
    assert.equal(service.environmentFolder("Acme", "DEV"), moved);
  }
  assert.equal(service.environmentFolder("Acme", "PROD"), null);
});

test("an environment that is not in the settings has a folder only for who asks for any environment", () => {
  marker(moved, "Other", "one");
  const path = join(moved, LIBRARY);
  assert.equal(service.folderOf(path), null);
  assert.equal(service.anyFolderOf(path), moved);
  assert.equal(service.anyFolderOf(join(root, "loose", "a.bml")), null);
});

test("the environment's own open folder wins over a second one that an older version made inside it", () => {
  marker(moved, "Acme", "DEV");
  const nested = join(moved, "Acme", "DEV");
  marker(nested, "Acme", "DEV");
  openFolder(moved);
  assert.equal(service.environmentFolder("Acme", "DEV"), moved);
  assert.equal(service.nestedFolder("Acme", "DEV"), nested);
});

test("a normal folder has no nested one", () => {
  write(LIBRARY, "");
  assert.equal(service.environmentFolder("Acme", "DEV"), env);
  assert.equal(service.nestedFolder("Acme", "DEV"), null);
});

test("a new environment goes in the first open folder, an existing one stays in the folder that has it", () => {
  const other = join(root, "moved", "second");
  mkdirSync(other, { recursive: true });
  workspace.workspaceFolders = [root, other].map((path) => ({ uri: { fsPath: path, scheme: "file" } }));
  assert.equal(service.folderOrNew("Acme", "PROD"), join(root, "Acme", "PROD"));
  mkdirSync(join(other, "Acme", "PROD"), { recursive: true });
  assert.equal(service.folderOrNew("Acme", "PROD"), join(other, "Acme", "PROD"));
  workspace.workspaceFolders = [];
  assert.equal(service.folderOrNew("Acme", "PROD"), null);
});
