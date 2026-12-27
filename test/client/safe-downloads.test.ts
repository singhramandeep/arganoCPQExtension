// Downloads, conflicts, reverts and backups on real files: no work of the user is lost, and a conflict stays until it is answered.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import { applyDeps, newVersions, versionsFolder } from "../helpers/versions.ts";

const { applyDownload } = await import("../../src/client/apply-download.ts");
const { registerConflicts, resolveConflict } = await import("../../src/client/commands/conflicts.ts");
const { publishBmlCommand } = await import("../../src/client/commands/publish.ts");
const { deleteCopyCommand } = await import("../../src/client/open-workspace.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");

type Say = (text: string, ...rest: unknown[]) => Promise<unknown>;
const stub = (globalThis as unknown as { vscodeStub: { window: { showWarningMessage: Say; showErrorMessage: Say }; Uri: Record<string, unknown>; workspace: Record<string, unknown> } }).vscodeStub;
stub.workspace.registerTextDocumentContentProvider = () => ({ dispose: () => undefined });
stub.Uri.from = (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` });
(stub.Uri as Record<symbol, unknown>)[Symbol.hasInstance] = (value?: { fsPath?: string }) => value?.fsPath !== undefined;

const LIB = "developerTools/bmlLibrary";
const code = (name: string): string => `${LIB}/${name}/${name}.bml`;
const metaOf = (name: string): string => `${LIB}/${name}/${name}-meta.json`;
const meta = (description: string): string => JSON.stringify({ description });
const at = (relative: string): string => join(env, relative);
const row = (name: string) => ({ kind: "script", path: at(code(name)) });
const ENVIRONMENT = { kind: "environment", customerName: "Acme", environmentName: "DEV" };

let service: InstanceType<typeof EnvironmentService>;
let deps: ReturnType<typeof applyDeps>;
let answer: string | undefined;
const commands = new Map<string, (...args: unknown[]) => Promise<unknown>>();

type Files = Record<string, string>;
const download = (files: Files, missing: string[] = []) =>
  applyDownload(env, Object.entries(files).map(([path, text]) => ({ path, data: new TextEncoder().encode(text) })), { ...deps, envName: "DEV", missing, output });

beforeEach(() => {
  reset();
  answer = undefined;
  service = new EnvironmentService({ get: async () => "secret" } as never, output);
  deps = applyDeps(service);
  stub.window.showWarningMessage = async (text, ...rest) => {
    seen.messages.push(text);
    return rest.includes(answer) ? answer : undefined;
  };
  const vscode = (globalThis as unknown as { vscodeStub: { commands: { registerCommand: unknown } } }).vscodeStub;
  const { registerCommand } = vscode.commands;
  vscode.commands.registerCommand = (name: string, handler: (...args: unknown[]) => Promise<unknown>) => (commands.set(name, handler), { dispose: () => undefined });
  registerConflicts({ subscriptions: [] } as never, { ...deps, service, output });
  vscode.commands.registerCommand = registerCommand;
});
const run = (name: string, source?: unknown): Promise<unknown> => (commands.get(`argano.bml.${name}`) ?? assert.fail(`${name} is not registered`))(source);

test("a download updates what the user did not change, keeps what CPQ did not change, and stops where both did", async () => {
  const first = await download({ [code("a")]: "a1", [code("b")]: "b1", [code("c")]: "c1", [metaOf("a")]: meta("x") });
  assert.equal(first.created, 3);
  write(code("b"), "b mine");
  write(code("c"), "c mine");
  const next: Files = { [code("a")]: "a2", [code("b")]: "b1", [code("c")]: "c2", [code("d")]: "d1", [metaOf("a")]: meta("y") };
  const { failed, ...counts } = await download(next);
  assert.deepEqual([counts, failed], [{ created: 1, updated: 1, kept: 1, same: 0, conflicts: 1, deleted: 0 }, []]);
  assert.deepEqual(["a", "b", "c", "d"].map((n) => read(code(n))), ["a2", "b mine", "c mine", "d1"]);
  assert.equal(read(metaOf("a")), meta("y"));

  for (let i = 0; i < 2; i++) assert.equal((await download(next)).conflicts, 1, "it stays a conflict until the user decides");
  assert.equal(read(code("c")), "c mine");
});

test("Save and Deploy are blocked by an open conflict, every time, and nothing is sent", async () => {
  await download({ [code("a")]: "a1" });
  write(code("a"), "mine");
  await download({ [code("a")]: "a2" });
  const realFetch = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => (sent++, new Response("{}"))) as typeof fetch;
  const errors: string[] = [];
  const { showErrorMessage } = stub.window;
  stub.window.showErrorMessage = async (text) => void errors.push(text);
  try {
    for (const action of ["save", "save", "deploy"] as const) await publishBmlCommand(action, { ...deps, service, output } as never, { fsPath: at(code("a")) } as never);
  } finally {
    globalThis.fetch = realFetch;
    stub.window.showErrorMessage = showErrorMessage;
  }
  assert.equal(errors.filter((text) => /stopped: somebody changed or deleted/.test(text)).length, 3, errors.join("\n"));
  assert.equal(sent, 0);
  assert.equal(read(code("a")), "mine");
});

test("the first download with this version: a script without a fetched version is replaced only when it is known to be CPQ's", async () => {
  write(code("a"), "a1");
  write(code("b"), "b1");
  await deps.tracker.recordDownloadedBatch(env, ["a", "b"].map((n) => ({ bmlPath: at(code(n)), text: { bml: `${n}1`, meta: null } })), "DEV");
  write(code("b"), "b mine");
  const { updated, conflicts } = await download({ [code("a")]: "a2", [code("b")]: "b1" });
  assert.deepEqual([updated, conflicts], [1, 1], "b differs from CPQ and nothing proves that only the user changed it");
  assert.deepEqual([read(code("a")), read(code("b"))], ["a2", "b mine"]);
});

test("a script that CPQ deleted stays until the user answers, and a process without code in the download is no deletion", async () => {
  const commerce = "commerceAndDocuments/processDefinition/alpha/transaction/libraries/t/t.bml";
  await download({ [code("a")]: "a1", [code("b")]: "b1", [commerce]: "t1" });
  assert.equal((await download({ [code("b")]: "b1" }, ["alpha"])).deleted, 1);
  assert.equal(read(code("a")), "a1");
  assert.equal(deps.versions.conflict(at(commerce)), undefined);

  answer = "Keep Mine";
  await resolveConflict(at(code("a")), { ...deps, service, output });
  assert.equal(read(code("a")), "a1");
  assert.equal(deps.versions.conflict(at(code("a"))), undefined);

  await download({ [code("a")]: "a1" }, ["alpha"]);
  assert.equal(deps.versions.conflict(at(code("b")))?.cpq, null);
  answer = "Delete";
  await resolveConflict(at(code("b")), { ...deps, service, output });
  assert.equal(existsSync(at(code("b"))), false);
  assert.equal(deps.versions.backups(at(code("b")))[0].bml, "b1", "also this one can be restored");
});

test("another file of the download is replaced after a backup, and one that is not text is kept when it differs", async () => {
  await download({ "x/readme.txt": "one" });
  write("x/readme.txt", "mine");
  writeFileSync(at("x/logo.bin"), Uint8Array.from([0xff, 0xfe, 0x00]));
  await download({ "x/readme.txt": "two", "x/logo.bin": "new" });
  assert.equal(read("x/readme.txt"), "two");
  assert.equal(deps.versions.backups(at("x/readme.txt"))[0].bml, "mine");
  assert.notEqual(read("x/logo.bin"), "new");
});

test("Revert to Last Fetched and Restore My Version undo each other", async () => {
  await download({ [code("a")]: "a1", [metaOf("a")]: meta("x") });
  write(code("a"), "mine");
  write(metaOf("a"), meta("mine"));
  await run("revertToFetched", row("a"));
  assert.equal(read(code("a")), "mine", "without an answer nothing changes");
  answer = "Revert";
  await run("revertToFetched", row("a"));
  assert.deepEqual([read(code("a")), read(metaOf("a"))], ["a1", meta("x")]);

  seen.pick = "a.bml";
  await run("restoreMyVersion", row("a"));
  assert.deepEqual([read(code("a")), read(metaOf("a"))], ["mine", meta("mine")]);
});

test("Revert All Changes reverts the ticked scripts only, and leaves conflicts alone", async () => {
  await download({ [code("a")]: "a1", [code("b")]: "b1", [code("c")]: "c1" });
  for (const n of ["a", "b", "c"]) write(code(n), `${n} mine`);
  await download({ [code("a")]: "a1", [code("b")]: "b1", [code("c")]: "c2" });
  answer = "Revert";
  seen.pick = "a";
  await run("revertAllToFetched", ENVIRONMENT);
  assert.deepEqual(["a", "b", "c"].map((n) => read(code(n))), ["a1", "b mine", "c mine"]);
  seen.pick = "c";
  await run("revertAllToFetched", ENVIRONMENT);
  assert.equal(read(code("c")), "c mine");
});

test("conflicts and fetched versions are there after a restart, and backups go after 30 days", async () => {
  const folder = versionsFolder();
  const versions = newVersions(folder);
  const path = write(code("a"), "mine");
  await versions.setFetched(path, { bml: "a1", meta: null });
  await versions.setConflict(path, { bml: "a2", meta: null });
  await versions.backUp(path, { bml: "old", meta: null });
  const after = newVersions(folder);
  assert.equal(after.fetched(path)?.bml, "a1");
  assert.equal(after.conflict(path)?.cpq?.bml, "a2");
  assert.equal(after.conflicts(env).length, 1);

  const DAY = 86_400_000;
  await after.deleteOldBackups(Date.now() + 29 * DAY);
  assert.equal(after.backups(path).length, 1);
  await after.deleteOldBackups(Date.now() + 31 * DAY);
  assert.equal(after.backups(path).length, 0);

  await after.backUp(path, { bml: "old", meta: null });
  await after.forgetFolder(env);
  assert.deepEqual([after.fetched(path), after.conflict(path), after.backups(path).length], [null, undefined, 1], "only the backups stay");
});

test("Delete Modifications deletes the copy only after an answer when it was edited", async () => {
  const copy = "open-workspace/Commerce Rules/check.bml";
  const path = write(copy, "return 1;");
  await deleteCopyCommand({ path } as never, output);
  assert.ok(existsSync(path));
  answer = "Delete";
  await deleteCopyCommand({ path } as never, output);
  assert.equal(existsSync(path), false);
});
