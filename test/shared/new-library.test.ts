import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { commerceProcesses, libraryFiles, libraryPresetForGroup, normalizeLibraryVarName, suggestVariableName, validateVariableName } from "../../src/shared/new-library.ts";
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
  const files = libraryFiles({ kind: "util", root: "/ws/Acme/DEV", varName: "calcTotal", displayName: "Calc Total", description: "Calculates quote total", authorName: "Jane", now: new Date(2026, 11, 21) });
  assert.equal(files.codePath, "/ws/Acme/DEV/developerTools/bmlLibrary/calcTotal/calcTotal.bml");
  assert.equal(files.metaPath, "/ws/Acme/DEV/developerTools/bmlLibrary/calcTotal/calcTotal-meta.json");
  assert.equal(classifyScriptFile(files.codePath)?.location.kind, "util");
  const meta = parseMeta(files.metaText).meta;
  assert.equal(meta?.name, "Calc Total");
  assert.equal(meta?.variableName, "calcTotal");
  assert.equal(meta?.description, "Calculates quote total");
  assert.deepEqual(meta?.attributes, []);
  assert.match(files.codeText, /Description: Calculates quote total/);
  assert.match(files.codeText, /^\/\*+\nLibrary: +Calc Total \(calcTotal\)\nAuthor: +Jane\nDate: +21\/12\/2026 /);
  assert.match(files.codeText, /Log: +21\/12\/2026 +Jane +Initial creation/);
});

test("a new commerce library lands in its process and level with _c suffix", () => {
  const files = libraryFiles({ kind: "commerce", root: "/ws/Acme/DEV", varName: "step", displayName: "Step", process: "oraclecpqo" });
  assert.equal(files.codePath, "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/step_c/step_c.bml");
  assert.equal(files.metaPath, "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/step_c/step_c-meta.json");
  const classified = classifyScriptFile(files.codePath);
  assert.equal(classified?.location.process, "oraclecpqo");
  assert.equal(classified?.location.level, "transaction");
  const meta = parseMeta(files.metaText).meta;
  assert.equal(meta?.variableName, "step_c");
  assert.deepEqual(meta?.systemAttributes, []);
});

test("normalizeLibraryVarName auto-appends _c only for commerce libraries", () => {
  assert.equal(normalizeLibraryVarName("commerce", "hello"), "hello_c");
  assert.equal(normalizeLibraryVarName("commerce", "hello_c"), "hello_c");
  assert.equal(normalizeLibraryVarName("util", "hello"), "hello");
});

test("a commerce library needs a process", () => {
  assert.throws(() => libraryFiles({ kind: "commerce", root: "/ws/a/b", varName: "x", displayName: "x" }), /process/i);
});

const GROUP = { envPath: "/ws/Acme/DEV", customerName: "Acme", environmentName: "DEV" };

test("right-clicking the Util Libraries group presets a util library in that environment", () => {
  assert.deepEqual(libraryPresetForGroup({ groupKind: "util", ...GROUP }), { kind: "util", root: "/ws/Acme/DEV", customerName: "Acme", environmentName: "DEV" });
});

test("right-clicking the Commerce Libraries group presets a commerce library in that environment", () => {
  assert.deepEqual(libraryPresetForGroup({ groupKind: "commerce", ...GROUP }), { kind: "commerce", root: "/ws/Acme/DEV", customerName: "Acme", environmentName: "DEV" });
});

test("right-clicking a commerce process also presets the process", () => {
  assert.equal(libraryPresetForGroup({ groupKind: "commerceProcess", processVarName: "widgetProc", ...GROUP })?.process, "widgetProc");
});

test("the Util and Commerce Libraries right-click entries match the tree's context values", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { contributes: { menus: Record<string, { command: string; when: string }[]> } };
  const entry = manifest.contributes.menus["view/item/context"].find((m) => m.command === "argano.bml.newLibrary");
  assert.match(entry?.when ?? "", /viewItem == utilLibrariesGroup/);
  assert.match(entry?.when ?? "", /viewItem == commerceLibrariesGroup/);
  assert.match(entry?.when ?? "", /viewItem == commerceProcessGroup/);
});

test("no preset for other groups, a missing group or a group without its environment", () => {
  assert.equal(libraryPresetForGroup({ groupKind: "dataTables", ...GROUP }), undefined);
  assert.equal(libraryPresetForGroup({ ...GROUP }), undefined);
  assert.equal(libraryPresetForGroup(undefined), undefined);
  assert.equal(libraryPresetForGroup({ groupKind: "util", customerName: "Acme", environmentName: "DEV" }), undefined);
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

test("the variable name is suggested from the library name", () => {
  const suggested = (name: string) => suggestVariableName("util", name);
  assert.deepEqual(["Calc Line Total", "ERP price-sync", "calcTotal", "2nd try", "Prüfe Preis", " ", "!!"].map(suggested), ["calcLineTotal", "erpPriceSync", "calcTotal", "ndTry", "prufePreis", "", ""]);
  assert.equal(suggestVariableName("commerce", "Calc Total"), "calcTotal_c");
});
