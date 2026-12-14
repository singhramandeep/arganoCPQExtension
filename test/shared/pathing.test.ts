import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyScriptFile, environmentRoot, isInsideEnvironment, normalizePath } from "../../src/shared/pathing.ts";

test("isInsideEnvironment is true under a marker or a CPQ layout folder, false for loose files", () => {
  assert.equal(isInsideEnvironment("/ws/cust/dev/util/x/x.bml", new Set(["/ws/cust/dev"])), true);
  assert.equal(isInsideEnvironment("/ws/cust/dev/developerTools/bmlLibrary/x/x.bml", new Set()), true);
  assert.equal(isInsideEnvironment("/ws/scratch.bml", new Set(["/ws/cust/dev"])), false);
});

test("normalizePath unifies separators, drive-letter case and trailing slashes", () => {
  assert.equal(normalizePath("C:\\Work\\Cust\\Dev\\"), "c:/Work/Cust/Dev");
  assert.equal(normalizePath("/a//b/./c/"), "/a/b/c");
  assert.equal(normalizePath("/a/b/../c"), "/a/c");
});

test("classifyScriptFile recognises util code and meta files", () => {
  const code = classifyScriptFile("/ws/c/dev/developerTools/bmlLibrary/formatLabel/formatLabel.bml");
  assert.deepEqual(code, {
    file: "code",
    location: { kind: "util", varName: "formatLabel", process: null, level: null, dir: "/ws/c/dev/developerTools/bmlLibrary/formatLabel" },
  });
  const meta = classifyScriptFile("/ws/c/dev/developerTools/bmlLibrary/formatLabel/formatLabel-meta.json");
  assert.equal(meta?.file, "meta");
});

test("classifyScriptFile recognises commerce libraries with process and level", () => {
  const code = classifyScriptFile("/ws/c/dev/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/currentStep/currentStep.bml");
  assert.equal(code?.location.kind, "commerce");
  assert.equal(code?.location.process, "oraclecpqo");
  assert.equal(code?.location.level, "transaction");
  assert.equal(code?.location.varName, "currentStep");
});

test("classifyScriptFile rejects files that are not library scripts", () => {
  assert.equal(classifyScriptFile("/ws/c/dev/developerTools/bmlLibrary/foo/other.bml"), null, "file name must equal folder name");
  assert.equal(classifyScriptFile("/ws/c/dev/notes/readme.md"), null);
  assert.equal(classifyScriptFile("/ws/c/dev/random/foo/foo.bml"), null, "unknown layout");
});

test("environmentRoot prefers a marker directory, then the folder above the layout, then the file's folder", () => {
  const file = "/ws/cust/dev/developerTools/bmlLibrary/a/a.bml";
  assert.equal(environmentRoot(file, new Set()), "/ws/cust/dev");
  assert.equal(environmentRoot(file, new Set(["/ws/cust"])), "/ws/cust");
  assert.equal(environmentRoot(file, new Set(["/ws/cust", "/ws/cust/dev"])), "/ws/cust/dev", "nearest marker wins");
  assert.equal(environmentRoot("/loose/x.bml", new Set()), "/loose");
});
