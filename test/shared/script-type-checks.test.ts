// The checks and suggestions that follow the Script type of a script in the Open Workspace. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeAllCode, productsIn } from "../../src/shared/all-code-tree.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { linesNotJudged } from "../../src/shared/lines-not-judged.ts";
import { buildLineStarts } from "../../src/shared/lines.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { CHOSEN_TYPES_FILE, expectedReturnOf, parseChosenTypes, SCRIPT_TYPES, serializeChosenTypes, startOf } from "../../src/shared/script-types.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog, ROOT } from "../helpers/script.ts";

const CONDITION = "Commerce Process/Quotes/Access Rule Condition/Check.bml";
const ACTION = "Commerce Process/Quotes/Constraint Rule Action/Check.bml";
const PRICE = "Configuration Price Amount/allEquipment/lamps/Pricing Rule (Base).bml";
const UNKNOWN = "Commerce Process/Quotes/New Thing/Check.bml";

function setup(file: string, code: string, area = "open-workspace", chosen = "{}"): { path: string; index: WorkspaceIndex } {
  const index = new WorkspaceIndex();
  const path = `${ROOT}/${area}/${file}`;
  index.upsertFile(`${ROOT}/open-workspace/${CHOSEN_TYPES_FILE}`, chosen);
  index.upsertFile(path, code);
  return { path, index };
}

const messages = (...args: Parameters<typeof setup>): string[] =>
  diagnose({ ...setup(...args), catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code === "script-type-return").map((d) => d.message);

test("a condition must return a Boolean, and only a certain other type is reported", () => {
  assert.deepEqual(messages(CONDITION, "return true;\n"), []);
  assert.deepEqual(messages(CONDITION, "return util.check();\n"), [], "not certain");
  assert.deepEqual(messages(CONDITION, 'return "true";\n'), ["A script of the type Access Rule Condition must return a Boolean, but this returns String"]);
  assert.deepEqual(messages(CONDITION, 'if (true) {\n\treturn 1;\n}\nreturn "";\n').length, 2, "each return is judged");
  assert.match(messages(CONDITION, "x = 1;\n")[0], /never returns a value/);
});

test("a constraint or validation action must return a Dictionary of String Dictionaries", () => {
  assert.deepEqual(messages(ACTION, startOf({ group: "Constraint Rule", type: "Constraint Rule Action", isKnown: true })), []);
  assert.match(messages(ACTION, 'r = dict("string");\nreturn r;\n')[0], /BM_CM_RULES_\* keys inside, but this returns String Dictionary/);
  assert.match(messages(ACTION, 'return "";\n')[0], /returns String/);
});

test("nothing is said about a type whose return value is not confirmed, or about All Code", () => {
  assert.deepEqual(messages(PRICE, 'return "";\n'), []);
  assert.deepEqual(messages(CONDITION, 'return "";\n', "all-code"), []);
});

test("the start of a new script passes its own check", () => {
  for (const { area, group, type } of SCRIPT_TYPES) {
    const file = area === "Commerce" ? `Commerce Process/Quotes/${type}/A.bml` : `${type.replace(" - ", "/")}/allEquipment/${group} (A).bml`;
    assert.deepEqual(messages(file, startOf({ group, type, isKnown: true })), [], type);
  }
});

test("an unknown type gets syntax errors only", () => {
  const codes = (code: string): string[] => diagnose({ ...setup(UNKNOWN, code), catalog, options: DEFAULT_OPTIONS }).map((d) => d.code);
  assert.deepEqual(codes("x = notDefined;\n"), []);
  assert.deepEqual([...new Set(codes("x = ;\n"))], ["syntax"]);
});

test("the chosen type decides the checks and the folder, also for an unknown one", () => {
  const chosen = serializeChosenTypes(new Map([[UNKNOWN.toLowerCase(), { group: "Filter Rule", type: "Filter Rule Condition", isKnown: true }]]));
  assert.match(messages(UNKNOWN, 'return "";\n', "open-workspace", chosen)[0], /Filter Rule Condition must return a Boolean/);
  const process = arrangeAllCode([UNKNOWN.split("/")], { hideLibraries: false, chosenTypes: parseChosenTypes(chosen) }).folders[0].folders[0];
  assert.deepEqual([process.folders[0].label, process.folders[0].folders[0].label], ["Filter Rule", "Filter Rule Condition"]);
  assert.deepEqual(process.folders[0].folders[0].files, [UNKNOWN.split("/")], "the file does not move");
});

test("a broken file of chosen types changes nothing, and a type that is not in the list stays unknown", () => {
  for (const broken of ["", "[]", "null", "{", '{"a":3}', '{"a":{"group":"x"}}']) assert.equal(parseChosenTypes(broken).size, 0, broken);
  assert.equal(parseChosenTypes('{"A.bml":{"group":"","type":"New Thing"}}').get("a.bml")?.isKnown, false);
});

test("the keys of a constraint come first only in a script that builds one", () => {
  const sortOf = (file: string): string | undefined => {
    const ctx = createScriptContext({ ...setup(file, "\n"), catalog, options: DEFAULT_OPTIONS });
    assert.ok(ctx !== undefined);
    return completionsAt(ctx, 0).find((c) => c.label === "BM_CM_RULES_OPERATOR")?.sortText;
  };
  assert.equal(sortOf(ACTION), "0BM_CM_RULES_OPERATOR");
  assert.equal(sortOf(CONDITION), undefined);
});

test("the products of the rules are listed with the ones above them", () => {
  const files = ["Configuration Rule Action/allEquipment/lamps/desk/Constraint Rule (A).bml", PRICE, CONDITION].map((file) => file.split("/"));
  assert.deepEqual(productsIn(files), [["allEquipment"], ["allEquipment", "lamps"], ["allEquipment", "lamps", "desk"]]);
});

test("every condition of the list returns a Boolean", () => {
  const conditions = SCRIPT_TYPES.filter((t) => t.type.endsWith("Condition"));
  assert.ok(conditions.length > 5);
  for (const type of conditions) assert.equal(expectedReturnOf({ ...type, isKnown: true }), "boolean");
});

test("a comment that ignores the check stays needed where the type of a return is not certain", () => {
  const judged = (file: string, code: string): boolean => {
    const ctx = createScriptContext({ ...setup(file, code), catalog, options: DEFAULT_OPTIONS });
    assert.ok(ctx !== undefined);
    return !linesNotJudged(ctx, buildLineStarts(code)).has("0 script-type-return");
  };
  assert.equal(judged(CONDITION, "return util.check();\n"), false);
  assert.equal(judged(CONDITION, "return true;\n"), true);
  assert.equal(judged(PRICE, "return util.check();\n"), true, "its type has no return value to judge");
});
