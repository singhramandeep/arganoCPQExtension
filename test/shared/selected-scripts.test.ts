// Comparing and exporting the rows that are selected in the Explorer. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { comparePlan, sameCodeMessage, titlesOf, zipPathsOf } from "../../src/shared/selected-scripts.ts";
import type { SelectedScript } from "../../src/shared/selected-scripts.ts";
import { createZip, extractZip } from "../../src/shared/zip.ts";

const script = (name: string, given: Partial<SelectedScript> = {}): SelectedScript => ({ name, environment: "Acme - DEV", area: "All Code", folders: ["Commerce", "Q", "Access Rule", name, "Access Rule Action"], code: "return 1;", ...given });

test("a title has only what tells the scripts apart", () => {
  assert.deepEqual(titlesOf([script("A"), script("A (duplicate)")]), ["A", "A (duplicate)"]);
  assert.deepEqual(titlesOf([script("A"), script("A", { environment: "Acme - TEST" })]), ["A (Acme - DEV)", "A (Acme - TEST)"]);
  assert.deepEqual(titlesOf([script("A"), script("A", { folders: ["Access Rule Condition"], area: "Open Workspace" })]), ["A (All Code, Access Rule Action)", "A (Open Workspace, Access Rule Condition)"]);
});

test("scripts of one rule are called by what they return, with their number", () => {
  const [one, two] = [script("A", { number: "Script 1", code: "return boards;" }), script("A (duplicate)", { number: "Script 2", code: "x = 1;" })];
  assert.deepEqual(titlesOf([one, two]), ["return boards (Script 1)", "A (duplicate)"], "one without a return keeps its name");
  assert.deepEqual(titlesOf([one, { ...one, environment: "Acme - TEST" }]), ["return boards (Script 1, Acme - DEV)", "return boards (Script 1, Acme - TEST)"]);
  assert.deepEqual(titlesOf([one, script("B")]), ["A", "B"], "another rule: the names of the rules");
});

test("the first script is the base, and scripts with its code are named and not compared", () => {
  const [a, b, c] = [script("A"), script("B", { code: "return 2;" }), script("C", { code: "return 1;\r\n" })];
  const plan = comparePlan([a, b, c]);
  assert.deepEqual([plan.base, plan.different, plan.same], [a, [b], [c]]);
  assert.equal(sameCodeMessage("A", ["C"], 1), "Same code as A: C. The comparison shows the other 1 script.");
  assert.equal(sameCodeMessage("A", ["C", "D"], 0), "Same code as A: C; D. There is nothing to compare.");
  assert.equal(sameCodeMessage("A", [], 2), null);
});

test("the zip has the folders of the Explorer, full file names, and each name once", () => {
  const long = "Rule ".repeat(16).trim();
  assert.deepEqual(zipPathsOf([script("A"), script("a"), script(long)]), [
    "All Code/Commerce/Q/Access Rule/A/Access Rule Action/A.bml",
    "All Code/Commerce/Q/Access Rule/a/Access Rule Action/a (2).bml",
    `All Code/Commerce/Q/Access Rule/${long.slice(0, 39)}/Access Rule Action/${long}.bml`,
  ]);
  assert.deepEqual(zipPathsOf([script("A", { folders: [] }), script("A", { folders: [], environment: "Acme - TEST" })]), ["Acme - DEV/All Code/A.bml", "Acme - TEST/All Code/A.bml"]);
  assert.deepEqual(zipPathsOf([script("../A:b", { folders: ["..", "x/y"] })]), ["All Code/-/x-y/..-A-b.bml"]);
});

test("a zip can say that its names are UTF-8", () => {
  const entries = [{ path: "Größe.bml", data: Buffer.from("return 1;") }];
  const [plain, utf8] = [createZip(entries), createZip(entries, { utf8Names: true, compress: true })].map((zip) => Buffer.from(zip));
  assert.deepEqual([plain.readUInt16LE(6), utf8.readUInt16LE(6)], [0, 0x0800]);
  assert.equal(extractZip(utf8)[0].path, "Größe.bml");
});
