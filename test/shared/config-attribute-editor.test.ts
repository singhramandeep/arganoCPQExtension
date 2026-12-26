// Checks, suggestions and hovers for configuration attributes in a copy of the Open Workspace. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfigAttribute } from "../../src/shared/config-attributes.ts";
import type { ConfigAttributesFile, ProductAttributes } from "../../src/shared/config-attributes.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ROOT = "/ws/Acme/DEV";
const COPY = `${ROOT}/open-workspace/Configuration Rule Condition/allEquipment/lamps/desk/small/Pricing Rule (A).bml`;
const CODE = "x = height + heigth;\nreturn x > 1;\n";

const product = (path: string[], name: string): ProductAttributes => ({ path, label: path.at(-1) ?? "All Products", attributes: [parseConfigAttribute({ variableName: name, name: `Label ${name}`, type: { displayValue: "Integer" } })!], arraySets: [], isComplete: true });
const saved = (isAllProductsKnown: boolean): ConfigAttributesFile => ({
  fetchedAt: "",
  environment: "DEV",
  families: [],
  isAllProductsKnown,
  products: [product(["lamps"], "colour"), product(["lamps", "desk"], "height"), product(["lamps", "desk", "small"], "bulb"), product(["lamps", "desk", "large"], "arm")],
});

function indexWith(file: ConfigAttributesFile | null, cpqCode?: string): WorkspaceIndex {
  const index = new WorkspaceIndex();
  if (file !== null) index.upsertFile(`${ROOT}/metadata/configuration-attributes.json`, JSON.stringify(file));
  if (cpqCode !== undefined) index.upsertFile(COPY.replace(".bml", "-cpq.json"), JSON.stringify({ code: cpqCode }));
  index.upsertFile(COPY, CODE);
  return index;
}
const unknown = (index: WorkspaceIndex): string[][] =>
  diagnose({ path: COPY, index, catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code === "undefined-variable").map((d) => [d.severity, d.message]);

test("a name that no level has gets a warning, or a hint when All Products is not known", () => {
  const [[severity, message], ...rest] = unknown(indexWith(saved(true)));
  assert.deepEqual([severity, rest], ["warning", []]);
  assert.match(message, /'heigth' is not found in this product, its line or its family, or in All Products/);
  const [[softer, hint]] = unknown(indexWith(saved(false)));
  assert.equal(softer, "information");
  assert.match(hint, /may be an All Products attribute/);
});

test("nothing is reported without the list, or for a name of the CPQ version", () => {
  assert.deepEqual(unknown(indexWith(null)), []);
  assert.deepEqual(unknown(indexWith(saved(true), "return heigth;")), []);
});

test("deleting a folder of the Open Workspace removes the scripts in it", () => {
  const index = indexWith(saved(true));
  index.removeFile(`${ROOT}/open-workspace/Configuration Rule Condition`);
  assert.equal(createScriptContext({ path: COPY, index, catalog, options: DEFAULT_OPTIONS }), undefined);
});

test("suggestions and hovers show the attributes of the product and the levels above it", () => {
  const ctx = createScriptContext({ path: COPY, index: indexWith(saved(false)), catalog, options: DEFAULT_OPTIONS })!;
  const labels = completionsAt(ctx, CODE.indexOf("height")).map((c) => c.label);
  assert.deepEqual(["colour", "height", "bulb", "arm"].map((name) => labels.includes(name)), [true, true, true, false]);
  assert.match(JSON.stringify(hoverAt(ctx, CODE.indexOf("height") + 1)), /Label height.*Product Line/);
  assert.match(JSON.stringify(hoverAt(ctx, CODE.indexOf("heigth") + 1)), /may be an All Products attribute/);
});
