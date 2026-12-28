// The metadata of a configuration copy follows its code, and keeps what the user wrote down. All names are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addConfigName, configMeta, configModel, configUse, NOT_IN_PRODUCT, removeConfigName } from "../../src/shared/config-meta.ts";
import { parseConfigAttribute } from "../../src/shared/config-attributes.ts";
import type { UsableAttributes } from "../../src/shared/config-attributes.ts";
import { insertTextOf } from "../../src/shared/insert-name.ts";
import { parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import type { ScriptMeta } from "../../src/shared/meta.ts";

const CODE = `total = height * 2;
rows = bmql("select Price from Lamp_Prices where Colour = $colour");
if (_system_user_login == "") { return ""; }
return util.format(total, false);
`;

const changed = (result: ReturnType<typeof addConfigName>): ScriptMeta => ("meta" in result ? result.meta : assert.fail(result.error));
const refused = (result: ReturnType<typeof addConfigName>): string => ("error" in result ? result.error : assert.fail("was accepted"));

function usable(missing: UsableAttributes["missing"], ...names: string[]): UsableAttributes {
  const product = { path: ["lamps"], label: "Lamps", attributes: [], arraySets: [], isComplete: true };
  const attributes = names.map((variableName) => ({ attribute: parseConfigAttribute({ variableName, name: `Label ${variableName}`, type: { displayValue: "Text" } })!, product, level: "Product Family" as const }));
  return { isAllProducts: false, missing, attributes };
}

test("the code gives the attributes, libraries and tables; own variables and names of CPQ are none", () => {
  assert.deepEqual(configUse(CODE), { attributes: ["colour", "height"], libraries: ["util.format"], tables: ["Lamp_Prices"] });
});

test("a name that was changed in the code is changed in the list, and an added one stays until the code uses it", () => {
  const meta = configMeta(CODE, "Rule", null);
  const withWidth = configMeta(CODE, "Rule", changed(addConfigName(meta, "configAttributes", " width ")));
  assert.deepEqual([withWidth.configAttributes, withWidth.addedNames], [["colour", "height", "width"], ["width"]]);
  const used = configMeta("return width + depth;", "Rule", withWidth);
  assert.deepEqual([used.configAttributes, used.libraryFunctions, used.addedNames], [["depth", "width"], [], undefined]);
  assert.deepEqual(configMeta("return depth;", "Rule", used).configAttributes, ["depth"], "not kept once the code has used it");
});

test("the file is read back as it was written, with the description", () => {
  const meta = { ...changed(addConfigName(configMeta(CODE, "Rule", null), "libraryFunctions", "util.round")), description: "Mine" };
  const back = parseMeta(serializeMeta(configMeta(CODE, "Rule", meta)));
  assert.deepEqual(back.errors, []);
  assert.deepEqual([back.meta?.libraryFunctions, back.meta?.description], [["util.format", "util.round"], "Mine"]);
});

test("a name that cannot be right is refused", () => {
  const meta = configMeta(CODE, "Rule", null);
  assert.match(refused(addConfigName(meta, "configAttributes", "a b")), /not a valid/);
  assert.match(refused(addConfigName(meta, "configAttributes", "height")), /already listed/);
  assert.match(refused(addConfigName(meta, "libraryFunctions", "commerce.total")), /only call Util/);
  assert.match(refused(addConfigName(meta, "configAttributes", " ")), /Enter a name/);
  assert.match(refused(addConfigName(meta, "configAttributes", "_system_user_login")), /CPQ always knows/);
  assert.match(refused(removeConfigName(meta, "height", CODE)), /used in the code/);
  assert.equal(changed(removeConfigName(changed(addConfigName(meta, "configAttributes", "width")), "width", CODE)).addedNames?.length, 0);
});

test("only a name that is certainly not of the product gets a warning, and never one of the CPQ version", () => {
  const code = "return height + odd + known;";
  const entries = (list: UsableAttributes | null) => configModel({ meta: configMeta(code, "Rule", null), code, usable: list, cpqNames: new Set(["known"]), libraries: [] }).sections[0].entries;
  assert.deepEqual(entries(usable("wrong", "height")).map((e) => [e.name, e.about, e.warning]), [["height", "String", undefined], ["known", undefined, undefined], ["odd", undefined, NOT_IN_PRODUCT]]);
  assert.ok(entries(usable("maybeAllProducts", "height")).every((e) => e.warning === undefined));
  assert.ok(entries(usable("unknown")).every((e) => e.warning === undefined && e.about === undefined));
  assert.ok(entries(null).every((e) => e.warning === undefined));
});

test("of two attributes with one name, the best match gives the type", () => {
  const list = usable("wrong", "height", "width");
  const other = parseConfigAttribute({ variableName: "height", name: "Other", type: { displayValue: "Integer" } })!;
  list.attributes.push({ ...list.attributes[0], attribute: other });
  const { sections } = configModel({ meta: configMeta("return height;", "Rule", null), code: "return height;", usable: list, cpqNames: new Set(), libraries: [] });
  assert.equal(sections[0].entries[0].about, "String");
});

test("the add boxes offer what is not listed, with the type", () => {
  const model = configModel({ meta: configMeta(CODE, "Rule", null), code: CODE, usable: usable("wrong", "height", "width"), cpqNames: new Set(), libraries: ["util.format", "util.round"] });
  assert.deepEqual(model.sections.map((s) => s.choices), [["width"], ["util.round"]]);
  assert.deepEqual(model.sections[0].choiceLabels, { width: "String, Label width" });
  assert.deepEqual(model.tables, ["Lamp_Prices"]);
});

test("a library is inserted with its parameters, a Line attribute with its row, and nothing else than a name", () => {
  assert.equal(insertTextOf("libraryFunctions", "util.round", ["value", "digits"]), "util.round(value, digits)");
  assert.equal(insertTextOf("subDocAttributes", "price_l", []), "line.price_l");
  assert.equal(insertTextOf("configAttributes", "height", []), "height");
  assert.equal(insertTextOf("configAttributes", "x; delete()", []), null);
  assert.equal(insertTextOf("libraryFunctions", "height", []), null);
});
