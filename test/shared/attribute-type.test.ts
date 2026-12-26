// A value of the wrong type in a configuration attribute. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfigAttribute } from "../../src/shared/config-attributes.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ROOT = "/ws/Acme/DEV";
const COPY = `${ROOT}/open-workspace/Configuration Rule Action/allEquipment/lamps/Recommendation Rule (A).bml`;
const attribute = (variableName: string, type: string, array = false, displayType = "Text") => parseConfigAttribute({ variableName, name: variableName, type: { displayValue: type }, displayType: { displayValue: displayType }, array });
const ATTRIBUTES = [attribute("title", "Text"), attribute("quantity", "Integer"), attribute("weight", "Float"), attribute("isTall", "Boolean"), attribute("banner", "HTML"), attribute("shipDate", "Date"), attribute("choices", "Integer", false, "Multi Select Menu"), attribute("rowSizes", "Integer", true)];

function indexWith(code: string, path = COPY): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.upsertFile(`${ROOT}/metadata/configuration-attributes.json`, JSON.stringify({ fetchedAt: "", environment: "DEV", families: [], isAllProductsKnown: false, products: [{ path: ["lamps"], label: "Lamps", attributes: ATTRIBUTES, arraySets: [], isComplete: true }] }));
  index.upsertFile(path, code);
  return index;
}
const found = (code: string, rule = "attribute-type", path = COPY): string[] => diagnose({ path, index: indexWith(code, path), catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code === rule).map((d) => d.message);

test("a value of another type gets a warning with the way to convert it", () => {
  assert.deepEqual(found("title = 5;"), ["'title' is a configuration attribute of type String, but this value is Integer; use string(value)"]);
  assert.deepEqual(found('quantity = "5";'), ["'quantity' is a configuration attribute of type Integer, but this value is String; use atoi(value)"]);
  assert.match(found("quantity = 5.5;")[0], /but this value is Float; use integer\(round\(value, 0\)\)/);
  assert.match(found('weight = "heavy";')[0], /use atof/);
  assert.match(found('isTall = "true";')[0], /type Boolean, but this value is String$/);
});

test("the type of an attribute that is read counts too", () => {
  assert.equal(found("quantity = title;").length, 1);
  assert.equal(found("x = weight * 2; quantity = x;").length, 1);
  assert.deepEqual(found("quantity = atoi(title); weight = quantity; title = string(weight);"), []);
});

test("nothing is reported for a value that fits or a type that is not certain", () => {
  assert.deepEqual(found('title = "a"; quantity = 5; weight = 5; weight = 5.5; isTall = quantity > 3;'), []);
  assert.deepEqual(found('banner = 5; shipDate = "01/01/2026"; choices = "1~2"; quantity = get(someDict, "key"); other = 5; other = "a";'), []);
});

test("a rule of all products has no types from one family, because the name can be its own variable", () => {
  const everywhere = COPY.replace("/lamps/", "/");
  assert.deepEqual(found('quantity = "big";', "attribute-type", everywhere), []);
  const condition = everywhere.replace("Rule Action", "Rule Condition");
  assert.deepEqual(found("title = 1 == 1; return title;", "script-type-return", condition), []);
});

test("rows of an array attribute are checked by the type of one row", () => {
  assert.deepEqual(found("rowSizes[0] = 5; rowSizes = integer[]{1, 2};"), []);
  assert.equal(found('rowSizes[0] = "a";').length, 1);
  assert.equal(found('rowSizes = string[]{"a"};').length, 1);
});

test("an attribute that only gets a value is not an unused variable", () => {
  assert.deepEqual(found("quantity = 5;", "unused-variable"), []);
  assert.equal(found("other = 5;", "unused-variable").length, 1);
});

test("the hover names the type as BML has it", () => {
  const code = "title = 5;";
  const ctx = createScriptContext({ path: COPY, index: indexWith(code), catalog, options: DEFAULT_OPTIONS })!;
  assert.match(JSON.stringify(hoverAt(ctx, 1)), /Type in BML\*\*: String/);
});
