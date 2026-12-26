// Get Configuration Attributes, its page and the counting. fetch is a local stub, so nothing calls CPQ. All names here are made up.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { env, output, preselected, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import { parseConfigAttributesFile, parseConfigAttributeUses } from "../../src/shared/config-attributes.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { fetchConfigAttributesCommand } = await import("../../src/client/commands/fetch-config-attributes.ts");
const { countConfigAttributeUses } = await import("../../src/client/config-attributes.ts");
const { ConfigAttributesPages } = await import("../../src/client/commands/config-attributes-panel.ts");
const { serverScriptsOf } = await import("../../src/client/open-workspace.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const FILE = "metadata/configuration-attributes.json";
const attribute = (variableName: string, displayType = "Text Field") => ({ variableName, name: `Label ${variableName}`, type: { displayValue: "Text" }, displayType: { displayValue: displayType }, status: { displayValue: "Active" }, required: false, array: false });

/** By the part of the address after productFamilies; a number is an HTTP error. */
const ANSWERS: Record<string, unknown[] | number> = {
  "": [{ variableName: "lamps", label: "Lamps" }, { variableName: "chairs", label: "Chairs" }],
  "/lamps/productLines": [{ _bm_pline_variable_name: "desk", _bm_pline_name: "Desk" }],
  "/lamps/productLines/desk/models": [{ _bm_model_variable_name: "small", _bm_model_name: "Small" }],
  "/lamps/attributes": [attribute("colour", "Single Select Menu")],
  "/lamps/attributes?showParentAttrs=true": [attribute("colour"), attribute("region")],
  "/lamps/productLines/desk/attributes": [attribute("height")],
  "/lamps/productLines/desk/models/small/attributes": [attribute("bulb")],
};

let requests: string[] = [];
function serve(t: { mock: { method: typeof import("node:test").mock.method } }, answers: Record<string, unknown[] | number>): void {
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const path = String(input).split("/productFamilies")[1];
    requests.push(path);
    const answer = answers[path] ?? [];
    return typeof answer === "number" ? new Response("{}", { status: answer }) : new Response(JSON.stringify({ items: answer }), { status: 200, headers: { "content-type": "application/json" } });
  });
}

beforeEach(() => {
  reset();
  requests = [];
  seen.pick = "Lamps";
});

test("the chosen families are read with their lines and models, and All Products comes from the parent attributes", async (t) => {
  serve(t, ANSWERS);
  assert.equal(await fetchConfigAttributesCommand(service, output, preselected), true, seen.messages.join());
  const saved = parseConfigAttributesFile(read(FILE));
  assert.deepEqual(saved?.products.map((p) => [p.path.join("/"), p.attributes.map((a) => a.variableName), p.isComplete]), [
    ["", ["region"], true],
    ["lamps", ["colour"], true],
    ["lamps/desk", ["height"], true],
    ["lamps/desk/small", ["bulb"], true],
  ]);
  assert.deepEqual([saved?.isAllProductsKnown, saved?.families.map((f) => f.isChosen)], [true, [true, false]]);
  assert.ok(!requests.some((path) => path.startsWith("/chairs")), "a family that is not ticked is not read");
});

test("the options of an All Products attribute are read from a family", async (t) => {
  const repeated = Object.fromEntries(["lamps", "chairs", "tables"].map((name) => [`/${name}/attributes`, [attribute("region", "Single Select Menu"), ...Array.from({ length: 20 }, (_, i) => attribute(`shared${i}`)), ...(name === "lamps" ? [attribute("bulb")] : [])]]));
  const requested: string[] = [];
  serve(t, { "": ["lamps", "chairs", "tables"].map((name) => ({ variableName: name, label: `Lamps ${name}` })), ...repeated });
  assert.equal(await fetchConfigAttributesCommand(service, output, preselected), true, seen.messages.join());
  assert.deepEqual(parseConfigAttributesFile(read(FILE))?.products.map((p) => [p.path.join("/"), p.attributes.length]), [["", 21], ["chairs", 0], ["lamps", 1], ["tables", 0]]);
  const pages = new ConfigAttributesPages(service, output);
  t.after(() => pages.dispose());
  await pages.open({ customerName: "Acme", environmentName: "DEV", configPath: ["lamps"] });
  requests = requested;
  await seen.pages[0].send({ type: "options", name: "region", path: [] });
  assert.deepEqual(requested, ["/chairs/attributes/region/menuItems"]);
});

test("a refused request stops everything and writes nothing", async (t) => {
  serve(t, { ...ANSWERS, "/lamps/productLines/desk/attributes": 403 });
  assert.equal(await fetchConfigAttributesCommand(service, output, preselected), false);
  assert.equal(existsSync(join(env, FILE)), false);
});

test("a product that CPQ does not answer for is marked as incomplete", async (t) => {
  serve(t, { ...ANSWERS, "/lamps/productLines/desk/attributes": 404 });
  assert.equal(await fetchConfigAttributesCommand(service, output, preselected), true, seen.messages.join());
  assert.deepEqual(parseConfigAttributesFile(read(FILE))?.products.filter((p) => !p.isComplete).map((p) => p.path.join("/")), ["lamps/desk"]);
});

test("one answer that never comes does not lose the rest", async (t) => {
  serve(t, ANSWERS);
  const answer = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("/models/small/attributes")) throw new TypeError("fetch failed");
    return answer(input);
  });
  assert.equal(await fetchConfigAttributesCommand(service, output, preselected), true, seen.messages.join());
  assert.deepEqual(parseConfigAttributesFile(read(FILE))?.products.filter((p) => !p.isComplete).map((p) => p.path.join("/")), ["lamps/desk/small"]);
  const pages = new ConfigAttributesPages(service, output);
  t.after(() => pages.dispose());
  await pages.open({ customerName: "Acme", environmentName: "DEV", configPath: ["lamps", "desk", "small"] });
  assert.match(seen.pages[0].html(), /did not answer every request/);
});

test("a site that leaves set members out of the plain list never makes an unknown name certain", async (t) => {
  serve(t, { ...ANSWERS, "/lamps/arraySets": [{ variableName: "rows", name: "Rows" }], "/lamps/arraySets/rows/attributes": [attribute("bulbs")] });
  await fetchConfigAttributesCommand(service, output, preselected);
  assert.equal(parseConfigAttributesFile(read(FILE))?.isAllProductsKnown, false);
});

test("uses are counted once per script, and a copy counts in place of its original", async (t) => {
  serve(t, ANSWERS);
  await fetchConfigAttributesCommand(service, output, preselected);
  const rule = "Configuration Rule Condition/allEquipment/lamps/desk/small/Pricing Rule (A).bml";
  write(`all-code/${rule}`, "return height > 1 and height < 5;");
  write("all-code/Configuration Rule Condition/allEquipment/lamps/desk/Pricing Rule (B).bml", "colour = 1; return height > colour;");
  write(`open-workspace/${rule}`, "return bulb > 1;");
  assert.equal(await countConfigAttributeUses(env, serverScriptsOf(env, null)), 2);
  assert.deepEqual(parseConfigAttributeUses(read("metadata/configuration-attribute-uses.json")), { "lamps/desk/small": { bulb: 1 }, "lamps/desk": { height: 1 } });
});

test("the page shows the levels of a product and reads the options of a menu after a click", async (t) => {
  serve(t, { ...ANSWERS, "/lamps/attributes/colour/menuItems": [{ displayValue: "Red", value: "r" }] });
  await fetchConfigAttributesCommand(service, output, preselected);
  const pages = new ConfigAttributesPages(service, output);
  t.after(() => pages.dispose());
  requests = [];
  assert.equal(await pages.open({ customerName: "Acme", environmentName: "DEV", configPath: ["lamps", "desk"] }), true);
  const html = seen.pages[0].html();
  assert.deepEqual(["height", "colour", "region", "bulb"].map((name) => html.includes(`<code>${name}</code>`)), [true, true, true, false]);
  assert.deepEqual(requests, [], "opening the page calls nothing");
  await seen.pages[0].send({ type: "options", name: "colour", path: ["lamps"] });
  assert.equal(requests.length, 1);
  assert.match(requests[0], /colour\/menuItems/);
});
