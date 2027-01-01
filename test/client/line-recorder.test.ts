import { reset, script, write } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import type * as vscode from "vscode";
import type { ActivityEvent, LinesEvent } from "../../src/shared/service-contract.ts";

const { LineRecorder } = await import("../../src/client/line-recorder.ts");
const { assistantWriting, recordScriptsWith, scriptCreated, scriptDeleted, writesAs } = await import("../../src/client/script-writes.ts");
const { scriptOfPath } = await import("../../src/shared/activity.ts");
const { parseActivityEvent } = await import("../../src/shared/service-contract.ts");

const START = Date.parse("2027-01-10T12:58:00.000Z");
const MINUTE = 60_000;
let clock = START;
let events: ActivityEvent[] = [];
const lines = (): LinesEvent[] => events.filter((event) => event.type === "lines");

function newRecorder() {
  return new LineRecorder({
    record: (event) => {
      assert.ok(parseActivityEvent(event).ok);
      events.push(event);
    },
    whereIs: (path) => ({ place: null, script: scriptOfPath(path) }),
    source: { version: "0.1.129", editor: "vscode" },
    now: () => clock,
  });
}

/** An open script that gets one more line at its end. */
function openScript(path: string, text: string) {
  const state = { text, isDirty: false };
  const document = {
    uri: { scheme: "file", fsPath: path },
    getText: () => state.text,
    get lineCount() {
      return state.text.split("\n").length;
    },
    get isDirty() {
      return state.isDirty;
    },
  } as unknown as vscode.TextDocument;
  const append = (line: string, isFromDisk = false): vscode.TextDocumentChangeEvent => {
    const all = state.text.split("\n");
    const end = { line: all.length - 1, character: all.at(-1)?.length ?? 0 };
    state.text += `\n${line}`;
    state.isDirty = !isFromDisk;
    return { document, contentChanges: [{ range: { start: end, end }, text: `\n${line}` }], reason: undefined } as unknown as vscode.TextDocumentChangeEvent;
  };
  return { document, append };
}

beforeEach(() => {
  reset();
  clock = START;
  events = [];
});

test("lines are added up and told when the hour is over, for the hour in which they were typed", () => {
  const recorder = newRecorder();
  const { document, append } = openScript(write(script("alpha", "price"), "a = 1;"), "a = 1;");
  recorder.opened(document);
  recorder.changed(append("b = 2;"));
  recorder.changed(append("c = 3;"));
  recorder.tick();
  assert.equal(lines().length, 0);
  clock += 3 * MINUTE;
  recorder.tick();
  const [event] = lines();
  assert.deepEqual([event?.hour, event?.scriptName, event?.typedAdded, event?.edited, event?.created], ["2027-01-10T12:00:00.000Z", "price", 2, true, false]);
  recorder.tick();
  recorder.closed(document);
  assert.equal(lines().length, 1);
});

test("closing the script or the window tells what is left", () => {
  const recorder = newRecorder();
  const one = openScript(write(script("alpha", "one"), "a = 1;"), "a = 1;");
  const two = openScript(write(script("alpha", "two"), "a = 1;"), "a = 1;");
  for (const { document, append } of [one, two]) {
    recorder.opened(document);
    recorder.changed(append("b = 2;"));
  }
  recorder.closed(one.document);
  recorder.tellAll();
  recorder.tellAll();
  assert.deepEqual(lines().map((e) => e.scriptName), ["one", "two"]);
});

test("a minute of work counts once; a change that came from disk is no work", () => {
  const recorder = newRecorder();
  const { document, append } = openScript(write(script("alpha", "price"), "a = 1;"), "a = 1;");
  recorder.opened(document);
  recorder.changed(append("b = 2;", true));
  assert.equal(events.length, 0);
  recorder.changed(append("c = 3;"));
  recorder.used();
  clock += MINUTE;
  recorder.used();
  assert.deepEqual(events.map((e) => e.type === "active" && e.minute), ["2027-01-10T12:58:00.000Z", "2027-01-10T12:59:00.000Z"]);
});

test("a download over a closed script counts as downloaded; the first download of a script does not count", async () => {
  recordScriptsWith(newRecorder());
  const path = write(script("alpha", "price"), "a = 1;\nb = 2;");
  await writesAs(path, "downloaded", async () => writeFileSync(path, "a = 1;\nb = 3;"));
  const added = path.replace("price.bml", "added.bml");
  await writesAs(added, "downloaded", async () => writeFileSync(added, "a = 1;"));
  assert.deepEqual(lines().map((e) => [e.scriptName, e.downloadedAdded, e.downloadedDeleted, e.edited]), [["price", 1, 1, false]]);
});

test("what the extension changes in an open script has the group that it says, and is counted once", async () => {
  const recorder = newRecorder();
  recordScriptsWith(recorder);
  const path = write(script("alpha", "price"), "a = 1;");
  const { document, append } = openScript(path, "a = 1;");
  recorder.opened(document);
  await writesAs(path, "ai", async () => {
    // A save inside is part of the same change.
    await writesAs(path, "typed", async () => recorder.changed(append("b = 2;")));
    writeFileSync(path, document.getText());
  });
  recorder.changed(append("c = 3;"));
  recorder.tellAll();
  assert.deepEqual(lines().map((e) => [e.aiAdded, e.typedAdded]), [[1, 1]]);
});

test("new and deleted scripts; All Code is never counted", async () => {
  recordScriptsWith(newRecorder());
  const path = write(script("alpha", "fresh"), "");
  scriptCreated(path);
  scriptDeleted(path);
  await writesAs(path.replace("fresh.bml", "typed.bml"), "typed", async () => writeFileSync(path.replace("fresh.bml", "typed.bml"), "a = 1;\nb = 2;"));
  const copy = write("all-code/Commerce Process/Quote/Access Rule Action/Check.bml", "a = 1;");
  scriptCreated(copy);
  await writesAs(copy, "downloaded", async () => writeFileSync(copy, "b = 2;"));
  assert.deepEqual(lines().map((e) => [e.scriptName, e.created, e.deleted, e.typedAdded]), [["fresh", true, false, 0], ["fresh", false, true, 0], ["typed", true, false, 2]]);
});

test("a recorder that fails stops no change, and a change that fails is not counted", async () => {
  const path = write(script("alpha", "price"), "a = 1;");
  const broken = (): never => {
    throw new Error("recorder");
  };
  recordScriptsWith({ writing: broken, created: broken, deleted: broken });
  assert.equal(await writesAs(path, "ai", async () => 7), 7);
  scriptCreated(path);
  recordScriptsWith(newRecorder());
  await assert.rejects(writesAs(path, "ai", async () => broken()), /recorder/);
  assert.equal(events.length, 0);
});

test("what Claude Code writes counts as AI, in an open and in a closed script; typing meanwhile does not", () => {
  const recorder = newRecorder();
  recordScriptsWith(recorder);
  const long = "x = 1; // a line that is much longer than forty characters";
  const { document, append } = openScript(write(script("alpha", "price"), "a = 1;"), "a = 1;");
  recorder.opened(document);
  const done = assistantWriting(document.uri.fsPath, false);
  recorder.changed(append("b = 2;"));
  recorder.closed(document);
  recorder.opened(document);
  done(true);
  recorder.changed(append(long, true));
  recorder.closed(document);
  const closed = write(script("alpha", "tax"), "a;\n");
  const end = assistantWriting(closed, false);
  writeFileSync(closed, "a;\nb;\n");
  end(true);
  assert.deepEqual(lines().map((e) => [e.scriptName, e.typedAdded, e.aiAdded, e.largeInsertAdded]), [["price", 1, 0, 0], ["price", 0, 1, 0], ["tax", 0, 1, 0]]);
});

test("what Copilot changes in the editor counts as AI until its tool ends; a tool that did not run changes nothing", () => {
  const recorder = newRecorder();
  recordScriptsWith(recorder);
  const { document, append } = openScript(write(script("alpha", "price"), "a = 1;"), "a = 1;");
  recorder.opened(document);
  assistantWriting(document.uri.fsPath, true);
  recorder.changed(append("b = 2;"));
  recorder.closed(document);
  recorder.opened(document);
  assistantWriting(document.uri.fsPath, true)(false);
  recorder.changed(append("c = 3;"));
  recorder.closed(document);
  assert.deepEqual(lines().map((e) => [e.typedAdded, e.aiAdded]), [[0, 1], [1, 0]]);
});
