import { test } from "node:test";
import assert from "node:assert/strict";
import { commerceProcesses, libraryFiles, validateVariableName } from "../../src/shared/new-library.ts";
import { classifyScriptFile } from "../../src/shared/pathing.ts";
import { parseMeta } from "../../src/shared/meta.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

test("variable names must be identifiers and not reserved words", () => {
  assert.equal(validateVariableName("calcTotal"), null);
  assert.equal(validateVariableName("_x1"), null);
  assert.match(validateVariableName("") ?? "", /required/i);
  assert.match(validateVariableName("1abc") ?? "", /letter|underscore/i);
  assert.match(validateVariableName("a b") ?? "", /letter|underscore/i);
  assert.match(validateVariableName("return") ?? "", /reserved/i);
});

test("a new util library lands in developerTools/bmlLibrary", () => {
  const files = libraryFiles({ kind: "util", root: "/ws/Acme/DEV", varName: "calcTotal", displayName: "Calc Total" });
  assert.equal(files.codePath, "/ws/Acme/DEV/developerTools/bmlLibrary/calcTotal/calcTotal.bml");
  assert.equal(files.metaPath, "/ws/Acme/DEV/developerTools/bmlLibrary/calcTotal/calcTotal-meta.json");
  assert.equal(classifyScriptFile(files.codePath)?.location.kind, "util");
  const meta = parseMeta(files.metaText).meta;
  assert.equal(meta?.name, "Calc Total");
  assert.equal(meta?.variableName, "calcTotal");
  assert.deepEqual(meta?.attributes, []);
});

test("a new commerce library lands in its process and level", () => {
  const files = libraryFiles({ kind: "commerce", root: "/ws/Acme/DEV", varName: "step", displayName: "Step", process: "oraclecpqo" });
  assert.equal(files.codePath, "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/step/step.bml");
  const classified = classifyScriptFile(files.codePath);
  assert.equal(classified?.location.process, "oraclecpqo");
  assert.equal(classified?.location.level, "transaction");
  assert.deepEqual(parseMeta(files.metaText).meta?.systemAttributes, []);
});

test("a commerce library needs a process", () => {
  assert.throws(() => libraryFiles({ kind: "commerce", root: "/ws/a/b", varName: "x", displayName: "x" }), /process/i);
});

test("commerceProcesses lists the processes of one environment", () => {
  const index = new WorkspaceIndex();
  const mk = (root: string, process: string, name: string) =>
    index.upsertFile(`${root}/commerceAndDocuments/processDefinition/${process}/transaction/libraries/${name}/${name}.bml`, "return 1;");
  mk("/ws/a/dev", "oraclecpqo", "x");
  mk("/ws/a/dev", "other", "y");
  mk("/ws/a/test", "elsewhere", "z");
  assert.deepEqual(commerceProcesses(index, "/ws/a/dev"), ["oraclecpqo", "other"]);
});
