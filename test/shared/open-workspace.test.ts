import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAllCodeIndex, planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { categoryOfFile, copyState, cpqVersion, originPathOf, parseOrigin, pathIn, processVarNameOf, serializeOrigin, workspaceScriptOf } from "../../src/shared/open-workspace.ts";

test("both areas have the same place for a script, and other paths have none", () => {
  const script = workspaceScriptOf("C:\\ws\\Acme\\DEV\\all-code\\Commerce Process\\Quotes\\Rule\\Check.bml");
  assert.deepEqual(script, { area: "allCode", root: "c:/ws/Acme/DEV", segments: ["Commerce Process", "Quotes", "Rule", "Check.bml"] });
  const copy = pathIn("openWorkspace", script!);
  assert.equal(copy, "c:/ws/Acme/DEV/open-workspace/Commerce Process/Quotes/Rule/Check.bml");
  assert.equal(workspaceScriptOf(copy.replace(".bml", "-meta.json"))?.segments.at(-1), "Check.bml", "the metadata belongs to the script");
  assert.equal(workspaceScriptOf(originPathOf(copy)), null);
  assert.equal(workspaceScriptOf("/ws/Acme/DEV/developerTools/bmlLibrary/a/a.bml"), null);
  assert.equal(workspaceScriptOf("/ws/Acme/DEV/all-code/all-code-paths.txt"), null);
});

test("the category names what a script belongs to", () => {
  assert.deepEqual(categoryOfFile(["Commerce Process", "Quotes", "Access Rule Action", "Check.bml"]), { category: "Commerce", place: "Quotes", kind: "Rules > Access Rule Action", process: "Quotes", isLibrary: false });
  assert.deepEqual(categoryOfFile(["Commerce Library Function", "Quotes", "Transaction", "sum.bml"]), { category: "Commerce", place: "Quotes", kind: "Commerce Library Function", process: "Quotes", isLibrary: true });
  assert.deepEqual(categoryOfFile(["Configuration Recommended Item", "allEquipment", "vision", "Parts.bml"]), { category: "Configuration", place: "allEquipment > vision", kind: "Configuration Recommended Item", process: null, isLibrary: false });
  assert.equal(categoryOfFile(["Util Library Function", "trim.bml"]).category, "Util");
  assert.equal(categoryOfFile(["Something new", "x.bml"]).category, "Other");
});

test("the index keeps the origin of each file and the processes, and a broken one is empty", () => {
  const plan = planAllCode([{ path: "Commerce Process : Quotes : Rule : Check?", scriptText: "x", dateAdded: "2026-01-02", dateModified: "2026-03-04" }]);
  const index = parseAllCodeIndex(serializeAllCodeIndex(plan.files, new Map([["Quotes / EU", "quotes_eu"]])));
  assert.deepEqual(index.files.get(plan.files[0].segments.join("/")), { location: "Commerce Process : Quotes : Rule : Check?", added: "2026-01-02", modified: "2026-03-04" });
  assert.equal(processVarNameOf("Quotes - EU", index.processes), "quotes_eu", "the name of the folder also finds it");
  assert.equal(processVarNameOf("Other", index.processes), null);
  for (const broken of ["", "[]", "null", '{"files":3}']) assert.equal(parseAllCodeIndex(broken).files.size, 0);
});

test("a copy knows its own changes and those of CPQ", () => {
  const origin = parseOrigin(serializeOrigin({ code: "a = 1;\n", location: "L", added: "", modified: "", process: "quotes", seen: null }))!;
  assert.deepEqual(copyState("a = 1;\r\n", origin, null), { edited: false, changedInCpq: false }, "line ends do not count");
  assert.deepEqual(copyState("a = 2;\n", origin, "a = 1;\n"), { edited: true, changedInCpq: false });
  assert.deepEqual(copyState("a = 1;\n", origin, "a = 3;\n"), { edited: false, changedInCpq: true });
  const fromSearch = { ...origin, seen: "a = 0;\n" };
  assert.equal(copyState("a = 1;\n", fromSearch, "a = 0;\n").changedInCpq, false, "All Code is older than the search result");
  assert.equal(cpqVersion(fromSearch, "a = 0;\n"), "a = 1;\n");
  assert.equal(cpqVersion(fromSearch, "a = 4;\n"), "a = 4;\n");
  assert.equal(parseOrigin("{"), null);
  assert.equal(parseOrigin('{"location":"L"}'), null);
});
