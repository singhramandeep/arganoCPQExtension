import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAllCodeIndex, planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { categoryOfFile, copyState, cpqVersion, originPathOf, parseOrigin, pathIn, processVarNameOf, serializeOrigin, serverScriptDocumentPath, workspaceScriptOf } from "../../src/shared/open-workspace.ts";

test("both areas have the same place for a script, and other paths have none", () => {
  const script = workspaceScriptOf("C:\\ws\\Acme\\DEV\\all-code\\Commerce Process\\Quotes\\Rule\\Check.bml");
  assert.deepEqual(script, { area: "allCode", root: "c:/ws/Acme/DEV", segments: ["Commerce Process", "Quotes", "Rule", "Check.bml"] });
  const copy = pathIn("openWorkspace", script!);
  assert.equal(copy, "c:/ws/Acme/DEV/open-workspace/Commerce Process/Quotes/Rule/Check.bml");
  assert.equal(workspaceScriptOf(copy.replace(".bml", "-meta.json"))?.segments.at(-1), "Check.bml", "the metadata belongs to the script");
  assert.equal(workspaceScriptOf(originPathOf(copy)), null);
  assert.equal(workspaceScriptOf("/ws/Acme/DEV/developerTools/bmlLibrary/a/a.bml"), null);
  assert.equal(workspaceScriptOf("/ws/Acme/DEV/all-code/all-code-paths.txt"), null);
  assert.equal(workspaceScriptOf("/open-workspace/Acme/DEV/developerTools/bmlLibrary/a/a.bml"), null, "a folder above the workspace can have the same name");
  assert.equal(workspaceScriptOf("/open-workspace/Acme/DEV/open-workspace/Util Library Function/a.bml")?.root, "/open-workspace/Acme/DEV");
  assert.equal(workspaceScriptOf("/all-code/Acme/DEV/open-workspace/Util Library Function/a.bml")?.area, "openWorkspace");
});

test("documents of rules with long names stay apart", () => {
  const path = (product: string): string => serverScriptDocumentPath({ root: "/ws", segments: ["Configuration Rule Action", "allEquipment", "lamps", "desk", product, `Pricing Rule (${"long ".repeat(12)}).bml`] }, null);
  assert.notEqual(path("small"), path("large"));
});

test("the category names what a script belongs to", () => {
  assert.deepEqual(categoryOfFile(["Commerce Process", "Quotes", "Access Rule Action", "Check.bml"]), { category: "Commerce", place: "Quotes", kind: "Access Rule > Access Rule Action", process: "Quotes", document: null, isLibrary: false, level: null, scriptType: { group: "Access Rule", type: "Access Rule Action", isKnown: true } });
  assert.deepEqual(categoryOfFile(["Commerce Library Function", "Quotes", "Transaction", "sum.bml"]), { category: "Commerce", place: "Quotes", kind: "Commerce Library Function", process: "Quotes", document: "Transaction", isLibrary: true, level: null, scriptType: null });
  assert.deepEqual(categoryOfFile(["Configuration Recommended Item", "allEquipment", "vision", "Recommended Items Rule (Parts).bml"]), {
    category: "Configuration",
    place: "allEquipment > vision",
    kind: "Recommended Items Rule > Configuration Recommended Item",
    process: null,
    document: null,
    isLibrary: false,
    level: "Product Family",
    scriptType: { group: "Recommended Items Rule", type: "Configuration Recommended Item", isKnown: true },
  });
  assert.equal(categoryOfFile(["Util Library Function", "trim.bml"]).category, "Util");
  assert.equal(categoryOfFile(["Something new", "x.bml"]).category, "Other");
});

test("the index keeps the origin of each file and the processes, and a broken one is empty", () => {
  const plan = planAllCode([{ path: "Commerce Process : Quotes : Rule : Check?", scriptText: "x", dateAdded: "2026-01-02", dateModified: "2026-03-04" }]);
  const index = parseAllCodeIndex(serializeAllCodeIndex(plan.files, new Map([["Quotes / EU", "quotes_eu"]])));
  assert.deepEqual(index.files.get(plan.files[0].segments.join("/")), { location: "Commerce Process : Quotes : Rule : Check?", added: "2026-01-02", modified: "2026-03-04" });
  assert.equal(processVarNameOf("Quotes - EU", index.processes), "quotes_eu", "the name of the folder also finds it");
  assert.equal(processVarNameOf("Other", index.processes), null);
  assert.equal(index.totals, null, "a download made before the totals were kept");
  const totals = { found: 5, deleted: 1, withoutCode: 2 };
  assert.deepEqual(parseAllCodeIndex(serializeAllCodeIndex([], new Map(), totals)).totals, totals);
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
  assert.deepEqual(copyState("a = 2;\n", origin, "a = 2;\n"), { edited: false, changedInCpq: false }, "the copy was pasted into CPQ");
  assert.equal(parseOrigin("{"), null);
  assert.equal(parseOrigin('{"location":"L"}'), null);
});
