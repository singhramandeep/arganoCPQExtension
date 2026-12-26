// Changing the Script type of a copy and writing a new script in the Open Workspace. All names here are made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import { planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { parseMeta } from "../../src/shared/meta.ts";

const { changeScriptType, newWorkspaceScript } = await import("../../src/client/script-type-commands.ts");
const { readChosenTypes, readCopy } = await import("../../src/client/open-workspace.ts");

interface Item {
  label: string;
  description?: string;
  kind?: number;
}
type Ask = (items: Item[]) => Item | undefined;
const stubWindow = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const { showQuickPick, showInputBox } = stubWindow;

/** Answers the lists in turn, then the question for the name. */
function answer(picks: Ask[], name?: string): Item[][] {
  const lists: Item[][] = [];
  stubWindow.showQuickPick = async (items: Item[]) => {
    lists.push(items);
    return picks[lists.length - 1]?.(items);
  };
  stubWindow.showInputBox = async ({ validateInput }: { validateInput: (text: string) => string | undefined }) => (name === undefined || validateInput(name) !== undefined ? undefined : name);
  return lists;
}
const named = (label: string, description?: string): Ask => (items) => items.find((i) => i.label === label && (description === undefined || i.description === description));

const COPY = "open-workspace/Commerce Process/Quotes/New Thing/Check.bml";
const scripts = ["Commerce Process : Quotes : New Thing : Check", "Commerce Process : Orders : Validations : B", "Configuration Rule Action : allEquipment:lamps:desk : Constraint Rule (A)", "Configuration Odd : allEquipment : Constraint Rule (B)"];

beforeEach(() => {
  reset();
  Object.assign(stubWindow, { showQuickPick, showInputBox });
  const { files } = planAllCode(scripts.map((path) => ({ path, scriptText: "return 1;" })));
  write("all-code/all-code-index.json", serializeAllCodeIndex(files, new Map([["Quotes", "alpha"], ["Orders", "beta"]])));
  write(COPY, "return 1;");
});

test("another type is remembered beside the copies, the file stays, and CPQ's type takes it back", async () => {
  const lists = answer([named("Filter Rule Condition")]);
  await changeScriptType(join(env, COPY));
  assert.equal(lists[0][0].label, "New Thing", "the type in CPQ comes first");
  assert.ok(!lists[0].some((i) => i.label.startsWith("Configuration ")), "a commerce script gets no configuration type");
  assert.deepEqual([...readChosenTypes(env).values()], [{ group: "Filter Rule", type: "Filter Rule Condition", isKnown: true }]);
  assert.equal(read(COPY), "return 1;");
  answer([(items) => items[0]]);
  await changeScriptType(join(env, COPY));
  assert.equal(readChosenTypes(env).size, 0);
});

test("a type that only this environment has can be chosen, with a warning sign", async () => {
  write("open-workspace/Commerce Process/Quotes/Validations/C.bml", "return 1;");
  const lists = answer([named("$(warning) New Thing")]);
  await changeScriptType(join(env, "open-workspace/Commerce Process/Quotes/Validations/C.bml"));
  assert.ok(!lists[0].some((i) => i.label.includes("Configuration Odd")));
  assert.deepEqual([...readChosenTypes(env).values()], [{ group: "", type: "New Thing", isKnown: false }]);
});

test("a read-only script and a library keep their type", async () => {
  const lists = answer([(items) => items[1]]);
  await changeScriptType(join(env, "all-code/Commerce Process/Quotes/New Thing/Check.bml"));
  await changeScriptType(join(env, "open-workspace/Util Library Function/trim.bml"));
  assert.equal(lists.length, 0);
});

test("a new commerce script lies where CPQ would put it, with its metadata and its first lines", async () => {
  const lists = answer([named("Constraint Rule Action"), named("Quotes")], "Only: one");
  assert.equal(await newWorkspaceScript(env, new Set(["alpha"]), output), true);
  assert.deepEqual(lists[1].map((i) => i.label), ["Quotes"], "not the process that is not selected");
  const base = "open-workspace/Commerce Process/Quotes/Constraint Rule Action/Only- one";
  assert.equal(read(`${base}.bml`), 'result = dict("dict<string>");\nreturn result;\n');
  assert.equal(parseMeta(read(`${base}-meta.json`)).errors.length, 0);
  assert.ok(!existsSync(join(env, `${base}-cpq.json`)), "it has no CPQ version");
});

test("a new configuration script gets the name CPQ gives such a rule, at the chosen level", async () => {
  const lists = answer([named("Configuration Rule Condition", "Pricing Rule"), named("allEquipment > lamps")], "Discount");
  assert.equal(await newWorkspaceScript(env, null, output), true);
  assert.deepEqual(lists[1].map((i) => [i.label, i.description]), [["allEquipment", "All Products"], ["allEquipment > lamps", "Product Family"], ["allEquipment > lamps > desk", "Product Line"]]);
  assert.equal(read("open-workspace/Configuration Rule Condition/allEquipment/lamps/Pricing Rule (Discount).bml"), "return false;\n");
});

test("a name that is taken, also in All Code, is refused", async () => {
  write("all-code/Commerce Process/Quotes/Validations/Taken.bml", "return 1;");
  answer([named("Validations"), named("Quotes")], "Taken");
  assert.equal(await newWorkspaceScript(env, null, output), false);
  assert.ok(!existsSync(join(env, "open-workspace/Commerce Process/Quotes/Validations")));
});

test("a script does not get the chosen type of a deleted one with the same name", async () => {
  const path = "Commerce Process/Quotes/Validation Rule Condition/Again.bml";
  write("open-workspace/script-types.json", JSON.stringify({ [path.toLowerCase()]: { group: "Constraint Rule", type: "Constraint Rule Action" } }));
  assert.equal(readChosenTypes(env).size, 1);
  answer([named("Validation Rule Condition"), named("Quotes")], "Again");
  assert.equal(await newWorkspaceScript(env, null, output), true);
  assert.equal(readChosenTypes(env).size, 0);
  assert.equal(read(`open-workspace/${path}`), "return false;\n");
});

test("a script that was written here and is in CPQ now is compared with All Code", async () => {
  const path = "Commerce Process/Quotes/Validation Rule Condition/Mine.bml";
  answer([named("Validation Rule Condition"), named("Quotes")], "Mine");
  assert.equal(await newWorkspaceScript(env, null, output), true);
  assert.equal(readCopy(join(env, "open-workspace", path)), null);
  write(`all-code/${path}`, "return true;\n");
  const copy = readCopy(join(env, "open-workspace", path));
  assert.deepEqual([copy?.origin.code, copy?.state], ["return true;\n", { edited: true, changedInCpq: false }]);
});

test("without All Code it says which step to run", async () => {
  reset();
  assert.equal(await newWorkspaceScript(env, null, output), false);
  assert.match(seen.messages[0], /Step 2: Get All Code/);
});
