import { test } from "node:test";
import assert from "node:assert/strict";
import { planInclude, planLeaveOut } from "../../src/shared/left-out-edit.ts";
import type { LeftOutPlan, RulesFileText } from "../../src/shared/left-out-edit.ts";

const WS = "/ws";
const DEV = "/ws/acme/dev";
const file = (path: string) => ({ path: `${DEV}/${path}`, isFolder: false });
const folder = (path: string) => ({ path: `${DEV}/${path}`, isFolder: true });
const rules = (text: string | null, at = DEV): RulesFileText => ({ folder: at, text });

function written(plan: LeftOutPlan): Record<string, string> {
  assert.equal(plan.kind, "write", JSON.stringify(plan));
  return plan.kind === "write" ? Object.fromEntries(plan.files.map((f) => [f.folder, f.text])) : {};
}

test("leaving out creates the rules file, with / at the end of a folder", () => {
  assert.deepEqual(written(planLeaveOut(file("vendor/Tax.bml"), [], DEV)), { [DEV]: '{\n  "leftOut": [\n    "vendor/Tax.bml"\n  ]\n}\n' });
  assert.deepEqual(written(planLeaveOut(folder("vendor"), [rules(null)], DEV)), { [DEV]: '{\n  "leftOut": [\n    "vendor/"\n  ]\n}\n' });
});

test("Windows paths are written with / and keep their letter case", () => {
  const plan = planLeaveOut({ path: "C:\\WS\\Vendor\\Tax.bml", isFolder: false }, [], "c:\\ws");
  assert.deepEqual(written(plan), { "c:\\ws": '{\n  "leftOut": [\n    "Vendor/Tax.bml"\n  ]\n}\n' });
});

test("other settings, the indent and the line ends of the file are kept", () => {
  const before = '{\r\n\t"rules": {\r\n\t\t"print-statement": "off",\r\n\t\t"my-old-rule": "loud"\r\n\t},\r\n\t"leftOut": [\r\n\t\t"old/"\r\n\t]\r\n}\r\n';
  const after = before.replace('"old/"', '"old/",\r\n\t\t"vendor/"');
  assert.equal(written(planLeaveOut(folder("vendor"), [rules(before)], DEV))[DEV], after);
  assert.equal(written(planInclude(folder("vendor"), [rules(after)]))[DEV], before);
});

test("what is left out already is not listed again, in any letter case and any rules file", () => {
  const nothing = (plan: LeftOutPlan, message: string): void => assert.deepEqual(plan, { kind: "nothing", message });
  nothing(planLeaveOut(file("vendor/tax.bml"), [rules('{ "leftOut": ["Vendor/TAX.bml"] }')], DEV), "tax.bml is already left out of the checks.");
  nothing(planLeaveOut(folder("vendor"), [rules('{ "leftOut": ["vendor/"] }')], DEV), "vendor is already left out of the checks.");
  nothing(
    planLeaveOut(file("vendor/tax.bml"), [rules('{ "leftOut": ["acme/dev/vendor/"] }', WS), rules(null)], DEV),
    "tax.bml is already left out of the checks, with its folder acme/dev/vendor/.",
  );
});

test("including again removes an empty list and leaves a valid rules file", () => {
  assert.equal(written(planInclude(file("a.bml"), [rules('{ "leftOut": ["A.bml", "a.bml"] }')]))[DEV], '{\n  "rules": {}\n}\n');
  assert.equal(
    written(planInclude(file("a.bml"), [rules('{ "rules": { "syntax": "hint" }, "leftOut": ["a.bml"] }')]))[DEV],
    '{\n  "rules": {\n    "syntax": "hint"\n  }\n}\n',
  );
});

test("including again changes every rules file that lists the script, and only those", () => {
  const files = [rules('{ "leftOut": ["acme/dev/a.bml", "b.bml"] }', WS), rules('{ "leftOut": ["a.bml"] }'), rules('{ "leftOut": ["x.bml"] }', `${DEV}/deep`)];
  const texts = written(planInclude(file("a.bml"), files));
  assert.deepEqual(Object.keys(texts), [WS, DEV]);
  assert.deepEqual(JSON.parse(texts[WS]), { leftOut: ["b.bml"] });
});

test("a rules file that cannot be read is not changed", () => {
  for (const text of ["{ not json", "", "[]", "null", '"text"', '{ "leftOut": "vendor/" }', '{ "rules": [] }', '{ "rules": null }']) {
    assert.deepEqual(planLeaveOut(file("a.bml"), [rules(text)], DEV), { kind: "unreadable", folder: DEV }, text);
    assert.deepEqual(planInclude(file("a.bml"), [rules(text)]), { kind: "unreadable", folder: DEV }, text);
  }
  assert.equal(planLeaveOut(file("a.bml"), [rules("{ not json", WS)], DEV).kind, "write", "another rules file does not matter");
});

test("a rules file without settings can be edited, and its other keys are kept", () => {
  assert.equal(written(planLeaveOut(file("a.bml"), [rules("{}")], DEV))[DEV], '{\n  "leftOut": [\n    "a.bml"\n  ]\n}\n');
  assert.deepEqual(JSON.parse(written(planLeaveOut(file("a.bml"), [rules('{ "$schema": "./rules.json" }')], DEV))[DEV]), { $schema: "./rules.json", leftOut: ["a.bml"] });
  assert.deepEqual(planInclude(file("a.bml"), [rules("{}")]), { kind: "nothing", message: "a.bml is not left out of the checks." });
});

test("including a script whose folder is left out explains it and offers to include the folder", () => {
  const files = [rules('{ "leftOut": ["acme/dev/vendor/"] }', WS), rules('{ "leftOut": ["vendor/tax.bml", "vendor/other.bml"] }')];
  assert.deepEqual(planInclude(file("vendor/tax.bml"), files), {
    kind: "folder",
    message: "tax.bml is left out of the checks with its folder acme/dev/vendor/. Do you want to include the whole folder?",
  });
  const texts = written(planInclude(file("vendor/tax.bml"), files, { withFolders: true }));
  assert.deepEqual(JSON.parse(texts[WS]), { rules: {} });
  assert.deepEqual(JSON.parse(texts[DEV]), { leftOut: ["vendor/other.bml"] });
});

test("the offer names every folder that keeps the script left out", () => {
  assert.deepEqual(planInclude(folder("vendor/tax/deep"), [rules('{ "leftOut": ["vendor/", "vendor/tax/"] }')]), {
    kind: "folder",
    message: "deep is left out of the checks with its folders vendor/ and vendor/tax/. Do you want to include these folders?",
  });
});

test("including what is not left out says so, also when something inside the folder is", () => {
  assert.deepEqual(planInclude(file("a.bml"), [rules(null)]), { kind: "nothing", message: "a.bml is not left out of the checks." });
  assert.deepEqual(planInclude(folder("vendor"), [rules('{ "leftOut": ["vendor/a.bml", "vendor/b/", "vendor2/"] }')]), {
    kind: "nothing",
    message: "vendor is not left out of the checks. 2 entries inside it are still left out.",
  });
});

test("including a folder keeps the entries inside it, and says so", () => {
  const plan = planInclude(folder("vendor"), [rules('{ "leftOut": ["vendor/", "vendor/a.bml"] }')]);
  assert.deepEqual(JSON.parse(written(plan)[DEV]), { leftOut: ["vendor/a.bml"] });
  assert.match(plan.kind === "write" ? plan.message : "", /1 entry inside it is still left out/);
});
