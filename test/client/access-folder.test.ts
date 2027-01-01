import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { AccessFolder } from "../../src/client/access-folder.ts";
import { accessSnapshot } from "../shared/service-contract-examples.ts";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");

function folderFor(t: { after: (run: () => void) => void }): string {
  const folder = mkdtempSync(join(tmpdir(), "bml-access-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("windows that start at the same moment get one key", async (t) => {
  const folder = folderFor(t);
  const module = pathToFileURL(join(import.meta.dirname, "../../src/client/access-folder.ts")).href;
  const code = `import { AccessFolder } from ${JSON.stringify(module)}; const f = new AccessFolder(process.argv[1]); console.log(f.computerKey(), f.claimQuestion());`;
  const windows = await Promise.all(Array.from({ length: 6 }, () => promisify(execFile)(process.execPath, ["--input-type=module-typescript", "-e", code, folder])));
  const answers = windows.map(({ stdout }) => stdout.trim().split(" "));
  assert.equal(new Set(answers.map(([key]) => key)).size, 1);
  assert.match(answers[0]?.[0] ?? "", /^[0-9a-f]{64}$/);
  assert.equal(answers.filter(([, asks]) => asks === "true").length, 1, "only one window asks for the name");
  assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith(".tmp")), []);
});

test("a damaged key is replaced, and the new one stays", (t) => {
  const folder = folderFor(t);
  writeFileSync(join(folder, "computer-key"), "half");
  const key = new AccessFolder(folder).computerKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(new AccessFolder(folder).computerKey(), key);
});

test("the first start stays the same, also without any contact", (t) => {
  const folder = folderFor(t);
  const first = new AccessFolder(folder).access(NOW);
  assert.deepEqual(first, { firstStartAt: "2027-01-10T12:00:00.000Z", lastContactAt: null, access: null });
  assert.deepEqual(new AccessFolder(folder).access(NOW + 1_000), first);
});

test("the last access is read again; a damaged file counts as no contact", (t) => {
  const folder = folderFor(t);
  const saved = { firstStartAt: "2027-01-01T00:00:00.000Z", lastContactAt: "2027-01-10T11:00:00.000Z", access: accessSnapshot };
  new AccessFolder(folder).saveAccess(saved);
  assert.deepEqual(new AccessFolder(folder).access(NOW), saved);
  writeFileSync(join(folder, "access.json"), '{"access":{"rules":1}');
  assert.equal(new AccessFolder(folder).access(NOW).access, null);
});

test("what a closed window left is taken once; the file of an open window stays", (t) => {
  const folder = folderFor(t);
  const open = new AccessFolder(folder);
  const closed = new AccessFolder(folder);
  open.saveWaiting("open");
  closed.saveWaiting("closed");
  const activity = join(folder, "activity");
  const closedFile = readdirSync(activity).find((name) => readFileSync(join(activity, name), "utf8") === "closed") ?? "";
  utimesSync(join(activity, closedFile), new Date(NOW - 600_000), new Date(NOW - 600_000));
  open.touchWaiting(NOW);
  const taken: string[] = [];
  for (const window of [new AccessFolder(folder), new AccessFolder(folder)]) window.takeLeftBehind(NOW, (text) => taken.push(text));
  assert.deepEqual(taken, ["closed"]);
  assert.equal(readdirSync(activity).length, 1);
});
