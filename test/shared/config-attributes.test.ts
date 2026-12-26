// Which configuration attributes a script of a product can use. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allProductsLink, countConfigUses, parseConfigAttribute, parseProduct, usableAttributes, withoutInherited } from "../../src/shared/config-attributes.ts";
import type { ConfigAttributesFile, ProductAttributes } from "../../src/shared/config-attributes.ts";
import { searchConfigAttributes } from "../../src/shared/ai-lookups.ts";

const product = (path: string[], names: string[], isComplete = true): ProductAttributes => ({
  path,
  label: path.at(-1) ?? "All Products",
  attributes: names.map((name) => {
    const parsed = parseConfigAttribute({ variableName: name, name: `Label ${name}`, type: { displayValue: "Text" } });
    assert.ok(parsed !== null);
    return parsed;
  }),
  arraySets: [],
  isComplete,
});

const file = (isAllProductsKnown = true): ConfigAttributesFile => ({
  fetchedAt: "2026-12-26T00:00:00Z",
  environment: "DEV",
  families: [{ variableName: "lamps", label: "Lamps", isChosen: true }],
  isAllProductsKnown,
  products: [
    ...(isAllProductsKnown ? [product([], ["region"])] : []),
    product(["lamps"], ["colour"]),
    product(["lamps", "desk"], ["height"]),
    product(["lamps", "desk", "small"], ["bulb"]),
    product(["lamps", "desk", "large"], ["arm"]),
  ],
});
const names = (path: string[], from = file(), uses = {}): string[] => usableAttributes(from, path, uses).attributes.map((a) => a.attribute.variableName);

test("a script uses its own level and every level above it, never a product beside it or below it", () => {
  assert.deepEqual(names(["lamps", "desk", "small"]).sort(), ["bulb", "colour", "height", "region"]);
  assert.deepEqual(names(["lamps", "desk"]).sort(), ["colour", "height", "region"]);
  assert.deepEqual(names(["lamps"]).sort(), ["colour", "region"]);
  assert.deepEqual(names([]).sort(), ["colour", "region"]);
});

test("an unknown name is wrong only when every level is known completely", () => {
  assert.equal(usableAttributes(file(), ["lamps", "desk", "small"], {}).missing, "wrong");
  assert.equal(usableAttributes(file(false), ["lamps", "desk", "small"], {}).missing, "maybeAllProducts");
  assert.equal(usableAttributes(file(), [], {}).missing, "unknown");
  assert.equal(usableAttributes(file(), ["chairs"], {}).missing, "unknown");
  const incomplete = file();
  incomplete.products[1].isComplete = false;
  assert.equal(usableAttributes(incomplete, ["lamps", "desk", "small"], {}).missing, "unknown");
});

test("the most used in the same product come first", () => {
  const uses = countConfigUses(file(), [
    { path: ["lamps", "desk", "small"], names: new Set(["height", "arm", "local"]) },
    { path: ["lamps", "desk", "large"], names: new Set(["colour"]) },
    { path: ["lamps", "desk", "large"], names: new Set(["colour"]) },
  ]);
  assert.deepEqual(names(["lamps", "desk", "small"], file(), uses), ["height", "colour", "bulb", "region"]);
  assert.deepEqual(names(["lamps", "desk", "large"], file(), uses)[0], "colour");
  assert.deepEqual(searchConfigAttributes(usableAttributes(file(), ["lamps", "desk", "small"], uses), "height").map((m) => [m.variableName, m.level, m.usedIn]), [["height", "Product Line", 1]]);
});

test("the number of uses leaves out an attribute of another family with the same name", () => {
  const both = file();
  both.products.push(product(["chairs"], ["colour"]));
  const uses = countConfigUses(both, [{ path: ["lamps"], names: new Set(["colour"]) }, ...Array.from({ length: 5 }, () => ({ path: ["chairs"], names: new Set(["colour"]) }))]);
  assert.equal(usableAttributes(both, ["lamps"], uses).attributes.find((a) => a.attribute.variableName === "colour")?.uses, 1);
});

test("CPQ's names for lines and models are read, and inherited attributes stay at their own level", () => {
  assert.deepEqual(parseProduct({ _bm_pline_variable_name: "desk", _bm_pline_name: "Desk" }), { variableName: "desk", label: "Desk" });
  assert.deepEqual(parseProduct({ _bm_model_variable_name: "small", _bm_model_name: "Small" }), { variableName: "small", label: "Small" });
  assert.equal(parseProduct({}), null);
  assert.equal(allProductsLink({ links: [{ rel: "self", href: "https://x.test/productFamilies" }] }), null);
  const cleaned = withoutInherited([product(["lamps"], ["colour"]), product(["lamps", "desk"], ["colour", "height"])]);
  assert.deepEqual(cleaned[1].attributes.map((a) => a.variableName), ["height"]);
});
