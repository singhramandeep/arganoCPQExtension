// How the Explorer arranges All Code, and which warnings its files show. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allCodeCount, arrangeAllCode, exportFoldersOf, isDeletedScript, ruleRowName, scriptCount } from "../../src/shared/all-code-tree.ts";
import { isExcludedScript } from "../../src/shared/server-scripts.ts";
import type { AllCodeFolder } from "../../src/shared/all-code-tree.ts";
import { planAllCode } from "../../src/shared/all-code.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const LOCATIONS = [
  "Util Library Function : Get Rate",
  "Commerce Library Function : Quote B : Transaction : Totals",
  "Commerce Library Function : Quote A : Transaction : Totals",
  "Commerce Process : Quote A : Validations : Check",
  "Commerce Process : Quote A : Access Rule Action : Hide field when address not found",
  "Configuration Price Amount : allEquipment : Pricing Rule (Base)",
  "Configuration Rule Action : allEquipment:lamps : Constraint Rule (Size)",
  "Configuration Rule Action : allEquipment:lamps:desk : Constraint Rule (Line)",
  "Configuration Rule Condition : allEquipment:lamps:desk:small : Constraint Rule (Model)",
  "Configuration Rule Comment :  Price Comment : allEquipment : Pricing Rule (Base)",
  "Function with id 12 not found.",
  "Something New : here : Script",
];

/** One line per script: its folders and its name. */
function lines(folder: AllCodeFolder, above = ""): string[] {
  return [...folder.folders.flatMap((f) => lines(f, `${above}${f.label}/`)), ...folder.files.map((f) => `${above}${f[f.length - 1]}`)];
}
const filesOf = (locations: string[]): string[][] => planAllCode(locations.map((path) => ({ path, scriptText: "return 1;" }))).files.map((f) => f.segments);

test("scripts are grouped by process, by product level and by kind", () => {
  assert.deepEqual(lines(arrangeAllCode(filesOf(LOCATIONS), { hideLibraries: false })), [
    "Commerce/Quote A/Commerce Library Function/Totals.bml",
    "Commerce/Quote A/Access Rule/Hide field when address not found/Hide field when address not found.bml",
    "Commerce/Quote A/Validation Rule/Check/Check.bml",
    "Commerce/Quote B/Commerce Library Function/Totals.bml",
    "Configuration/allEquipment/Pricing Rule/Base/Configuration Price Amount/Pricing Rule (Base).bml",
    "Configuration/allEquipment/Pricing Rule/Base/Configuration Rule Comment - Price Comment/Pricing Rule (Base).bml",
    "Configuration/allEquipment/lamps/Constraint Rule/Size/Constraint Rule (Size).bml",
    "Configuration/allEquipment/lamps/desk/Constraint Rule/Line/Constraint Rule (Line).bml",
    "Configuration/allEquipment/lamps/desk/small/Constraint Rule/Model/Constraint Rule (Model).bml",
    "BML Utility/Get Rate.bml",
    "Other/Something New/here/Script.bml",
  ]);
});

test("a name keeps its own separators and never becomes a folder", () => {
  const files = filesOf(["Configuration Rule Action : allEquipment:lamps : Discount : EMEA", "Commerce Process : Q : Validations : A : B", "Util Library Function : C : D"]);
  assert.deepEqual(lines(arrangeAllCode(files, { hideLibraries: false })), [
    "Commerce/Q/Validation Rule/A - B/A - B.bml",
    "Configuration/allEquipment/lamps/Other Rules/Discount - EMEA/Discount - EMEA.bml",
    "BML Utility/C - D.bml",
  ]);
});

test("the setting hides both library folders and nothing else", () => {
  const all = lines(arrangeAllCode(filesOf(LOCATIONS), { hideLibraries: false }));
  assert.deepEqual(lines(arrangeAllCode(filesOf(LOCATIONS), { hideLibraries: true })), all.filter((l) => !/Library Function|Utility/.test(l)));
});

test("All Code says how many of the scripts CPQ found are shown, and why the others are not", () => {
  const files = filesOf(LOCATIONS);
  const processes = new Map([["Quote A", "quote_a"], ["Quote B", "quote_b"]]);
  const isExcluded = (segments: readonly string[]): boolean => isExcludedScript(segments, processes, new Set(["quote_a"]));
  const totals = { found: 1700, deleted: 3, withoutCode: 1 };
  assert.deepEqual(allCodeCount(files, { hideLibraries: false }, null), { text: "11 scripts", reasons: [] });
  assert.deepEqual(allCodeCount(files, { hideLibraries: true, isExcluded }, totals), {
    text: "8 of 1,700 scripts",
    reasons: ["3 scripts deleted in CPQ", "1 result without code", "1 script of commerce processes that are not selected", "2 libraries hidden by the setting"],
  });
  const shown = arrangeAllCode(files, { hideLibraries: false, isExcluded });
  assert.equal(scriptCount(shown), 10);
  assert.ok(!lines(shown).some((line) => line.includes("Quote B")));
});

test("nothing is excluded without a selection or without the name of the process", () => {
  const rule = ["Commerce Process", "Quote B", "Validations", "Check.bml"];
  assert.equal(isExcludedScript(rule, new Map([["Quote B", "quote_b"]]), null), false);
  assert.equal(isExcludedScript(rule, new Map(), new Set(["quote_a"])), false);
  assert.equal(isExcludedScript(["Util Library Function", "a.bml"], new Map(), new Set(["quote_a"])), false);
  assert.equal(isExcludedScript(rule, new Map([["Quote B", "quote_b"]]), new Set(["quote_a"])), true);
});

test("a second document of a process keeps the document folders", () => {
  const files = filesOf(["Commerce Library Function : Q : Transaction : A", "Commerce Library Function : Q : Order : B"]);
  assert.deepEqual(lines(arrangeAllCode(files, { hideLibraries: false })), ["Commerce/Q/Commerce Library Function/Order/B.bml", "Commerce/Q/Commerce Library Function/Transaction/A.bml"]);
});

test("only the whole text of CPQ means a deleted script, also in a folder made by 0.1.107", () => {
  assert.ok(isDeletedScript(["Function with id 12 not found."]));
  assert.ok(isDeletedScript(["Function with id 12 not found (duplicate).bml"]));
  assert.ok(!isDeletedScript(["Rule when function with id 12 not found."]));
  assert.ok(!isDeletedScript(["Commerce Process", "Q", "Validations", "Function with id 12 not found."]));
  const plan = planAllCode([{ path: "Function with id 12 not found.", scriptText: "x" }]);
  assert.deepEqual([plan.files.length, plan.deleted, plan.locations], [0, 1, ["Function with id 12 not found."]]);
  assert.deepEqual(lines(arrangeAllCode([["Function with id 12 not found.bml"]], { hideLibraries: false })), []);
});

test("All Code shows no problems; a loose script does", () => {
  const codes = (path: string, source: string): string[] => {
    const index = new WorkspaceIndex();
    index.upsertFile(path, source);
    return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).map((d) => d.code);
  };
  const inside = "/ws/acme/dev/all-code/Configuration Rule Action/allEquipment/a.bml";
  assert.ok(!codes(inside, "return lampSize;").includes("undefined-variable"));
  assert.ok(codes("/ws/scratch/a.bml", "return lampSize;").includes("undefined-variable"));
  assert.deepEqual(codes(inside, "x = ;"), [], "the code runs on the server, and the user cannot change it here");
  assert.ok(codes("/ws/scratch/a.bml", "x = ;").includes("syntax"));
});

test("the scripts of one rule are in its folder, the condition before the action", () => {
  const rule = (type: string, name = "Hide Address"): string => `Commerce Process : Q : ${type} : ${name}`;
  const files = filesOf([rule("Access Rule Action"), rule("Access Rule Action"), rule("Access Rule Action"), rule("Access Rule Condition"), rule("Access Rule Action", "Other")]);
  const all = arrangeAllCode(files, { hideLibraries: false });
  assert.deepEqual(lines(all), [
    "Commerce/Q/Access Rule/Hide Address/Access Rule Condition/Hide Address.bml",
    "Commerce/Q/Access Rule/Hide Address/Access Rule Action/Hide Address.bml",
    "Commerce/Q/Access Rule/Hide Address/Access Rule Action/Hide Address (duplicate).bml",
    "Commerce/Q/Access Rule/Hide Address/Access Rule Action/Hide Address (duplicate 2).bml",
    "Commerce/Q/Access Rule/Other/Other.bml",
  ]);
  const [hide, other] = all.folders[0].folders[0].folders[0].folders;
  assert.deepEqual([hide.rule, other.rule], [{}, { type: "Access Rule Action" }], "one type has no folder, so the rule says it");
  const [condition, action] = hide.folders;
  assert.deepEqual(condition.files.map((file) => ruleRowName(file, 1)), ["Hide Address.bml"]);
  assert.deepEqual(action.files.map((file) => ruleRowName(file, 3)), ["Script 1", "Script 2", "Script 3"]);
  // A copy in the Open Workspace keeps the number that it has in All Code.
  assert.equal(ruleRowName(action.files[2], 1), "Script 3");
});

test("each type of rule has its types in the agreed order, and an unknown one last", () => {
  const types = ["Configuration Zebra", "Configuration Rule Comment :  Price Comment", "Configuration Price Amount", "Configuration Price Include", "Configuration Rule Condition"];
  const files = filesOf(types.map((type) => `${type} : allEquipment : Pricing Rule (Base)`));
  const [rule] = arrangeAllCode(files, { hideLibraries: false }).folders[0].folders[0].folders[0].folders;
  assert.deepEqual(rule.folders.map((f) => [f.label, f.isUnknownType]), [
    ["Configuration Rule Condition", false],
    ["Configuration Price Include", false],
    ["Configuration Price Amount", false],
    ["Configuration Rule Comment - Price Comment", false],
    ["Configuration Zebra", true],
  ]);
});

test("rules with one name stay apart in another type of rule, product or process", () => {
  const files = filesOf([
    "Commerce Process : Q : Access Rule Action : Same",
    "Commerce Process : Q : Constraint Rule Action : Same",
    "Commerce Process : R : Access Rule Action : Same",
    "Configuration Rule Condition : allEquipment:lamps : Constraint Rule (Same)",
    "Configuration Rule Condition : allEquipment:desks : Constraint Rule (Same)",
  ]);
  const all = lines(arrangeAllCode(files, { hideLibraries: false }));
  assert.equal(new Set(all.map((line) => line.slice(0, line.lastIndexOf("/")))).size, 5);
});

test("two long names that are the same on disk are two rules", () => {
  const long = "x".repeat(90);
  const files = filesOf([`Commerce Process : Q : Validations : ${long}a`, `Commerce Process : Q : Validations : ${long}b`]);
  assert.equal(arrangeAllCode(files, { hideLibraries: false }).folders[0].folders[0].folders[0].folders.length, 2);
});

test("the folders of a zip always have the type, and libraries have none of a rule", () => {
  assert.deepEqual(filesOf(["Commerce Process : Q : Validations : Check", "Util Library Function : Rate"]).map((file) => exportFoldersOf(file)), [["Commerce", "Q", "Validation Rule", "Check", "Validations"], ["BML Utility"]]);
});
