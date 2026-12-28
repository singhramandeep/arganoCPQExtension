// Downloads, conflicts, reverts and backups on real files: no work of the user is lost, and a conflict stays until it is answered.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import { applyDeps, newVersions, versionsFolder } from "../helpers/versions.ts";

const { applyDownload, noteCreatedScript } = await import("../../src/client/apply-download.ts");
const { historyOf, registerConflicts, resolveConflict, restoreStored } = await import("../../src/client/commands/conflicts.ts");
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
const download = (files: Files, missing: string[] = [], since = deps.versions.mark()) =>
  applyDownload(env, Object.entries(files).map(([path, text]) => ({ path, data: new TextEncoder().encode(text) })), { ...deps, envName: "DEV", missing, output, since });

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
  assert.deepEqual([counts, failed], [{ created: 1, updated: 1, kept: 1, same: 0, conflicts: 1, deleted: 0, outdated: 0 }, []]);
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

test("a download that CPQ made before a Save does not undo that Save, and does not call a new script deleted", async () => {
  await download({ [code("a")]: "a1" });
  const requested = deps.versions.mark();
  for (const n of ["a", "fresh"]) {
    const path = write(code(n), `${n} saved`);
    await deps.versions.setFetched(path, { bml: `${n} saved`, meta: null });
    await deps.tracker.recordDownloadedScript(path, { bml: `${n} saved`, meta: null }, "DEV");
  }
  const { outdated, updated, deleted } = await download({ [code("a")]: "a1" }, [], requested);
  assert.deepEqual([outdated, updated, deleted], [2, 0, 0]);
  assert.equal(read(code("a")), "a saved");
  assert.equal(deps.versions.fetched(at(code("a")))?.bml, "a saved");
  assert.equal(deps.versions.conflicts(env).length, 0);
});

test("an older download does not clear a conflict that a newer one found", async () => {
  await download({ [code("a")]: "a1" });
  write(code("a"), "mine");
  const requested = deps.versions.mark();
  await download({ [code("a")]: "a2" });
  await download({ [code("a")]: "a1" }, [], requested);
  assert.equal(deps.versions.conflict(at(code("a")))?.cpq?.bml, "a2");
});

test("text that the user writes while the download is being compared is not replaced", async () => {
  await download({ [code("a")]: "a1" });
  const { isKnownOnCpq } = deps.tracker;
  deps.tracker.isKnownOnCpq = function (...args) {
    const known = isKnownOnCpq.apply(this, args);
    write(code("a"), "typed just now"); // after the script was read, before it is written
    return known;
  };
  const { conflicts } = await download({ [code("a")]: "a2" });
  assert.deepEqual([conflicts, read(code("a"))], [1, "typed just now"]);
});

test("a new script with the name of one that was fetched before is a conflict at once", async () => {
  await download({ [code("a")]: "a1", [code("b")]: "b1" });
  write(code("a"), "a new library");
  for (const n of ["a", "b", "never"]) await noteCreatedScript(at(code(n)), deps.versions);
  assert.deepEqual(deps.versions.conflicts(env).map(({ cpq }) => cpq?.bml), ["a1"]);
  assert.equal((await download({ [code("a")]: "a1", [code("b")]: "b1" })).conflicts, 1, "the next download does not take it for a change of the old one");
  assert.equal(read(code("a")), "a new library");
});

test("a new script does not replace an open conflict by the older fetched version", async () => {
  await download({ [code("a")]: "a1" });
  write(code("a"), "mine");
  await download({ [code("a")]: "a2" });
  write(code("a"), "a new library");
  await noteCreatedScript(at(code("a")), deps.versions);
  assert.equal(deps.versions.conflict(at(code("a")))?.cpq?.bml, "a2");
});

test("a script that was saved to another environment is not taken for CPQ's version of its own", async () => {
  const path = write(code("a"), "mine");
  await deps.tracker.recordDownloadedScript(path, { bml: "mine", meta: null }, "UAT");
  assert.equal((await download({ [code("a")]: "a2" })).conflicts, 1);
  assert.equal(read(code("a")), "mine");
});

test("an open script that is formatted when it is saved still ends as CPQ's text, and typing after that stays", async (t) => {
  const workspace = stub.workspace as { textDocuments: unknown[]; applyEdit: unknown; openTextDocument: unknown };
  const { applyEdit, openTextDocument } = workspace;
  t.after(() => void Object.assign(workspace, { textDocuments: [], applyEdit, openTextDocument }));
  for (const typed of [undefined, "typed after the update"]) {
    const path = write(code("a"), "a1");
    await deps.versions.clearConflict(path);
    await deps.versions.setFetched(path, { bml: "a1", meta: null });
    let text = "a1";
    let edits = 0;
    const doc = {
      uri: { fsPath: path, scheme: "file" }, isDirty: false, lineCount: 1, getText: () => text,
      save: async () => {
        if (edits === 1) text = text.trimEnd(); // what files.trimTrailingWhitespace does
        write(code("a"), text);
        doc.isDirty = false;
        if (edits === 1 && typed !== undefined) setImmediate(() => ([text, doc.isDirty] = [typed, true]));
        return true;
      },
    };
    workspace.textDocuments = [doc];
    workspace.openTextDocument = async () => doc;
    workspace.applyEdit = async (change: { text: string }) => ((text = change.text), (doc.isDirty = true), edits++, true);
    await download({ [code("a")]: "a2  " });
    if (typed === undefined) assert.equal(read(code("a")), "a2  ");
    else assert.equal(text, typed);
  }
});

test("an answer about a deleted script does not count when a download found it again meanwhile", async () => {
  await download({ [code("a")]: "a1" });
  await download({});
  stub.window.showWarningMessage = async () => {
    await deps.versions.setConflict(at(code("a")), { bml: "a2", meta: null });
    return "Delete";
  };
  await resolveConflict(at(code("a")), { ...deps, service, output });
  assert.equal(read(code("a")), "a1");
  assert.equal(deps.versions.conflict(at(code("a")))?.cpq?.bml, "a2");
});

test("a Meta file that arrives without its script does not replace the user's", async () => {
  write(metaOf("a"), meta("mine"));
  await download({ [metaOf("a")]: meta("CPQ") });
  assert.equal(read(metaOf("a")), meta("mine"));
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

  const mine = historyOf(at(code("a")), deps.versions).find(({ origin }) => origin === "mine") ?? assert.fail("not in the list");
  assert.equal(await restoreStored(at(code("a")), mine, { ...deps, service, output }), false, "without an answer nothing changes");
  assert.equal(read(code("a")), "a1");
  answer = "Restore";
  assert.equal(await restoreStored(at(code("a")), mine, { ...deps, service, output }), true);
  assert.deepEqual([read(code("a")), read(metaOf("a"))], ["mine", meta("mine")]);
  assert.ok(historyOf(at(code("a")), deps.versions).some(({ origin, bml }) => origin === "mine" && bml === "a1"), "what was there is stored first");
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

test("a merge that ends up the same as CPQ's version is green, and any other kept version is not", async () => {
  const merges: [string, string, string][] = [["a2\n", '{"description":"x"}', "green"], ["a2", '{ "description": "x" }', "green"], ["a2 and mine", '{"description":"x"}', "orange"]];
  for (const [code2, meta2, color] of merges) {
    await download({ [code("a")]: "a1\n", [metaOf("a")]: meta("x") });
    write(code("a"), "mine");
    await download({ [code("a")]: "a2\n", [metaOf("a")]: meta("x") });
    stub.window.showWarningMessage = async () => {
      write(code("a"), code2);
      write(metaOf("a"), meta2);
      return "Keep Mine";
    };
    await resolveConflict(at(code("a")), { ...deps, service, output } as never);
    assert.equal(deps.versions.conflict(at(code("a"))), undefined);
    assert.equal((await deps.tracker.shownStatus(at(code("a"))))?.color, color, code2);
    reset();
    deps = applyDeps(service);
  }
});

test("a conflict that is found while Keep Mine is stored stays open, also after a restart", async () => {
  for (const merged of ["mine", "a2"]) {
    reset();
    const folder = versionsFolder();
    const versions = newVersions(folder);
    deps = { ...applyDeps(service), versions };
    await download({ [code("a")]: "a1" });
    write(code("a"), "mine");
    await download({ [code("a")]: "a2" });
    stub.window.showWarningMessage = async () => {
      write(code("a"), merged);
      return "Keep Mine";
    };
    let found: Promise<void> | undefined;
    const { clearConflict } = versions;
    versions.clearConflict = (path) => {
      const cleared = clearConflict.call(versions, path);
      found ??= versions.setConflict(path, { bml: "a3", meta: null });
      return cleared;
    };
    await resolveConflict(at(code("a")), { ...deps, service, output } as never);
    await found;
    assert.equal(versions.conflict(at(code("a")))?.cpq?.bml, "a3", merged);
    assert.equal(newVersions(folder).conflict(at(code("a")))?.cpq?.bml, "a3", "after a restart");
  }
});

test("a conflict that is found while Use CPQ's or an answer about a deleted script is carried out stays open", async () => {
  for (const [theirs, choice] of [["a2", "Use CPQ's"], [null, "Delete"]] as const) {
    reset();
    deps = applyDeps(service);
    const { versions } = deps;
    await download({ [code("a")]: "a1" });
    write(code("a"), "mine");
    await download(theirs === null ? {} : { [code("a")]: theirs });
    stub.window.showWarningMessage = async (text) => (seen.messages.push(text), choice);
    const { backUp } = versions;
    versions.backUp = async (path, text) => {
      await backUp.call(versions, path, text);
      await versions.setConflict(path, { bml: "a3", meta: null });
    };
    await resolveConflict(at(code("a")), { ...deps, service, output } as never);
    write(code("a"), "still here"); // conflicts of a script that is gone are not listed
    assert.equal(versions.conflict(at(code("a")))?.cpq?.bml, "a3", choice);
    assert.ok(seen.messages.some((text) => /changed on CPQ again in the meantime/.test(text)), choice);
  }
});
