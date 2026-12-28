// The master list of Script types, and how a location of CPQ finds its type. All rule names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeAllCode, categoryOf, unknownTypesIn, shownNameOf } from "../../src/shared/all-code-tree.ts";
import { planAllCode } from "../../src/shared/all-code.ts";
import { commerceTypeOf, configurationTypeOf, productLevelOf, SCRIPT_TYPES, typeLabel, ruleNameOf } from "../../src/shared/script-types.ts";

const segmentsOf = (path: string): string[] => planAllCode([{ path, scriptText: "return 1;" }]).files[0].segments;

test("every type is in the list once per group, and a commerce type has one group", () => {
  const keys = SCRIPT_TYPES.map((t) => `${t.area}/${t.group}/${t.type}`.toLowerCase());
  assert.equal(new Set(keys).size, keys.length);
  const commerce = SCRIPT_TYPES.filter((t) => t.area === "Commerce").map((t) => t.type.toLowerCase());
  assert.equal(new Set(commerce).size, commerce.length);
});

test("every type of the list is found again from the location CPQ sends", () => {
  for (const { area, group, type } of SCRIPT_TYPES) {
    const path = area === "Commerce" ? `Commerce Process : Q : ${type} : A` : `${type.replace(" - ", " :  ")} : allEquipment:lamps : ${group} (A)`;
    assert.deepEqual(categoryOf(segmentsOf(path)).scriptType, { group, type, isKnown: true }, path);
  }
});

test("another spelling of capitals is the same type", () => {
  assert.equal(commerceTypeOf("validation rule ACTION").type, "Validation Rule Action");
  assert.equal(configurationTypeOf("configuration price amount", "pricing rule (A)").isKnown, true);
});

test("a known type in the wrong group, and a rule without a group, are unknown", () => {
  assert.deepEqual(configurationTypeOf("Configuration Price Amount", "Constraint Rule (A)"), { group: "Constraint Rule", type: "Configuration Price Amount", isKnown: false });
  assert.deepEqual(configurationTypeOf("Configuration Rule Action", "Discount"), { group: "Other Rules", type: "Configuration Rule Action", isKnown: false });
});

test("the products of a configuration rule give its level", () => {
  const level = (products: string): string | null => categoryOf(segmentsOf(`Configuration Rule Action : ${products} : Constraint Rule (A)`)).level;
  assert.deepEqual(["allEquipment", "allEquipment:a", "allEquipment:a:b", "allEquipment:a:b:c"].map(level), ["All Products", "Product Family", "Product Line", "Model"]);
  assert.equal(productLevelOf(4), null);
  assert.equal(categoryOf(segmentsOf("Commerce Process : Q : Validations : A")).level, null);
});

test("unknown types are named once and only their own folder is marked", () => {
  const files = ["Commerce Process : Q : New Thing : A", "Commerce Process : Q : New Thing : B", "Commerce Process : Q : Validations : C", "Util Library Function : D", "Something New : E"].map(segmentsOf);
  assert.deepEqual(unknownTypesIn(files).map(typeLabel), ["New Thing", "Something New"]);
  const process = arrangeAllCode(files, { hideLibraries: false }).folders[0].folders[0];
  assert.deepEqual(process.folders.map((f) => [f.label, f.isUnknownType]), [["New Thing", true], ["Validation Rule", false]]);
});

test("the name of a rule is shown without its group, and keeps everything that is its own", () => {
  const cases = [
    ["Recommendation Rule (Set Voltage)", "Set Voltage"],
    ["recommendation rule ([Pumps] Hide (old) sizes)", "[Pumps] Hide (old) sizes"],
    ["Recommendation Rule (Size (2))", "Size (2)"],
    ["Recommendation Rule (2)", "2"],
    ["Recommendation Rule (Size) (duplicate)", "Size (duplicate)"],
    ["Recommendation Rule (Size) (duplicate 3)", "Size (duplicate 3)"],
    ["Recommendation Rule (Size) (2)", "Size (2)"],
    ["Recommendation Rule (A long name that is cut", "A long name that is cut"],
    ["Recommendation Rule (A long name that is cut (duplicate)", "A long name that is cut (duplicate)"],
    ["Recommendation Rule (Cut behind (a bracket)", "Cut behind (a bracket)"],
    ["Recommendation Rule ()", "Recommendation Rule ()"],
    ["Constraint Rule (Size)", "Constraint Rule (Size)"],
    ["Recommendation Rule", "Recommendation Rule"],
  ];
  for (const [name, expected] of cases) assert.equal(ruleNameOf(name, "Recommendation Rule"), expected, name);
});

test("only configuration rules of a known group lose the prefix", () => {
  const shown = (...segments: string[]): string => shownNameOf(segments[segments.length - 1], segments);
  for (const group of ["Constraint Rule", "Hiding Attribute Rule", "Pricing Rule", "Configuration Flow Rule", "Recommended Items Rule"]) {
    assert.equal(shown("Configuration Rule Condition", "allEquipment", "lamps", `${group} (Size).bml`), "Size.bml");
  }
  assert.equal(shown("Configuration Rule Condition", "allEquipment", "Odd Rule (Size).bml"), "Odd Rule (Size).bml");
  assert.equal(shown("Commerce Process", "Quotes", "Constraint Rule Action", "Constraint Rule (Size).bml"), "Constraint Rule (Size).bml");
});
