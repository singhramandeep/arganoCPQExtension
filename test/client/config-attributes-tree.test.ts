// The rows of Configuration Attributes in the Explorer. All names here are made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { env, output, reset, write } from "../helpers/vscode-stub.ts";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";
import { parseConfigAttribute, usableAttributes } from "../../src/shared/config-attributes.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { readConfigAttributes } = await import("../../src/client/config-attributes.ts");
const { configAttributesHtml } = await import("../../src/client/webviews/config-attributes-html.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const statuses = { shownStatus: async () => ({ mark: "", color: "green" as const, words: "", tooltip: "", undeployed: false }) };
const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), statuses, noTasks, noSearches);
type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;

const attribute = (variableName: string, type: string, displayType = "Text", arraySet: string | null = null) => parseConfigAttribute({ variableName, name: `Label ${variableName}`, type: { displayValue: type }, displayType: { displayValue: displayType } }, arraySet);
const product = (path: string[], label: string, attributes: unknown[], arraySets: unknown[] = []) => ({ path, label, attributes, arraySets, isComplete: true });

beforeEach(() => {
  reset();
  const products = [
    product([], "All Products", [attribute("region", "Text", "Single Select Menu"), attribute("isLarge", "Boolean"), attribute("finish", "Text", "Single Select Pick List")]),
    product(["lamps"], "Lamps", [attribute("weight", "Float"), attribute("bulbs", "Integer", "Text", "rows")], [{ variableName: "rows", label: "Rows" }]),
    product(["lamps", "desk"], "Desk", [], [{ variableName: "rows", label: "Rows" }]),
  ];
  write("metadata/configuration-attributes.json", JSON.stringify({ fetchedAt: "", environment: "DEV", families: [], isAllProductsKnown: true, products }));
});

test("the page offers the options of every attribute that the tree calls a menu", () => {
  const file = readConfigAttributes(env);
  assert.ok(file);
  const html = configAttributesHtml({ place: { customer: "Acme", environment: "DEV", type: "non-prod" }, file, path: [], usable: usableAttributes(file, [], {}), nonce: "n", cspSource: "c" });
  assert.deepEqual([...html.matchAll(/data-options="(\w+)"/g)].map((m) => m[1]).sort(), ["finish", "region"]);
});

function open(...path: string[]): Node {
  let node: Node | undefined;
  for (const label of ["Acme", "DEV", "Configuration Attributes", ...path]) {
    node = tree.getChildren(node).find((n) => n.label === label);
    assert.ok(node, `${label} is missing`);
  }
  return node as Node;
}
const labels = (...path: string[]): string[] => tree.getChildren(open(...path)).map((n) => n.label);
const icon = async (...path: string[]): Promise<string> => ((await tree.getTreeItem(open(...path))).iconPath as { id: string }).id;

test("a product shows its attributes by type and array set", () => {
  assert.deepEqual(labels(), ["All Products", "Lamps (lamps)"]);
  assert.deepEqual(labels("All Products"), ["Boolean", "Text"]);
  assert.deepEqual(labels("All Products", "Text"), ["finish", "region"]);
  assert.deepEqual(labels("Lamps (lamps)"), ["Desk (desk)", "Float", "Array set: Rows", "From All Products"]);
  assert.deepEqual(labels("Lamps (lamps)", "Array set: Rows"), ["Integer"]);
  assert.deepEqual(labels("Lamps (lamps)", "Array set: Rows", "Integer"), ["bulbs"]);
});

test("a product without attributes of its own shows those of the levels above it, the nearest first", () => {
  assert.deepEqual(labels("Lamps (lamps)", "Desk (desk)"), ["From Lamps (lamps)", "From All Products"]);
  assert.deepEqual(labels("Lamps (lamps)", "Desk (desk)", "From Lamps (lamps)"), ["Float", "Array set: Rows"]);
  assert.deepEqual(labels("Lamps (lamps)", "Desk (desk)", "From All Products", "Boolean"), ["isLarge"]);
});

test("the icons are those of Commerce Attributes, and a name can be copied", async () => {
  assert.equal(await icon("Lamps (lamps)", "From All Products"), "symbol-namespace");
  assert.equal(await icon("Lamps (lamps)", "Array set: Rows"), "symbol-class");
  assert.equal(await icon("All Products", "Text"), "symbol-type-parameter");
  assert.equal(await icon("All Products", "Text", "region"), "symbol-enum");
  assert.equal(await icon("All Products", "Boolean", "isLarge"), "symbol-field");
  const item = await tree.getTreeItem(open("All Products", "Text", "region"));
  assert.deepEqual([item.contextValue, item.description, item.collapsibleState], ["bmlAttribute", "Label region", 0]);
  assert.match(String(item.tooltip), /Type in BML: String/);
});

test("a file that cannot be read is called damaged, and a missing one not fetched", () => {
  write("metadata/configuration-attributes.json", "<<<<<<< HEAD");
  assert.deepEqual(labels(), ["Damaged file"]);
  rmSync(join(env, "metadata/configuration-attributes.json"));
  assert.deepEqual(labels(), ["Not fetched yet"]);
});

test("damaged system attributes are called damaged, and missing ones not fetched", () => {
  write("metadata/alpha/attributes.json", JSON.stringify({ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [], transactionLine: [] }));
  const system = (): string => {
    const rows = ["Acme", "DEV", "Commerce Attributes"].reduce<Node | undefined>((node, label) => tree.getChildren(node).find((n) => n.label === label), undefined);
    return tree.getChildren(rows).find((n) => n.label === "System")?.description ?? "";
  };
  assert.match(system(), /^Not fetched/);
  write("metadata/system-attributes.json", "<<<<<<< HEAD");
  assert.match(system(), /^Damaged file/);
});
