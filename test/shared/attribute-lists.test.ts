// Which -meta.json list an attribute goes in, and its BML name. Regression: AI-written metadata listed the attributes.json
// name `_shipTo_t_company_name` (CPQ rejected it) and put `_parent_doc_number` on the header.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchAttributes, parseCommonVariables } from "../../src/shared/ai-lookups.ts";
import { analyzeEnvironmentVariables, analyzeSystemAttributes, renderSystemAttributesMarkdown } from "../../src/shared/analyze-code.ts";
import { bmlHeaderName, correctPlacement, environmentSystemAttributes, knownCommerceAttributesFrom, splitAttributes } from "../../src/shared/attribute-lists.ts";
import { explorerAttributes } from "../../src/shared/attributes-explorer.ts";
import type { ProcessAttributesFile } from "../../src/shared/attributes.ts";
import { workspaceSymbols } from "../../src/shared/features/workspace-symbols.ts";
import { addMetaEntry } from "../../src/shared/meta-panel-model.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { addAttributeToMetaText, buildMetadata, regenerateMetaText, syncMetaText } from "../../src/shared/meta-actions.ts";
import { createMetaTemplate, parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import type { ScriptMeta } from "../../src/shared/meta.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { parseSystemAttributes, parseSystemAttributesJson, serializeSystemAttributes, systemAttributesPage } from "../../src/shared/system-attributes.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const attr = (variableName: string, usageType = "System") => ({ label: variableName, description: "", userDefault: null, variableName, type: "Text", usageType, dateModified: null });

const FILE: ProcessAttributesFile = {
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("_shipTo_t_company_name"), attr("_soldTo_t_city"), attr("_parent_doc_number"), attr("_document_number"), attr("_system_buyside_id"), attr("_flag_enabled"), attr("status_t", "General")],
  transactionLine: [attr("_document_number"), attr("_parent_doc_number"), attr("_part_number"), attr("netPrice_l", "General")],
};
const SYSTEM = parseSystemAttributes([
  { variableName: "_system_buyside_id", label: "Buyside Id", description: "Transaction id", type: "String" },
  { variableName: "_flag_enabled", label: "Flag", description: "", type: "Boolean" },
]);
const KNOWN = knownCommerceAttributesFrom(FILE, SYSTEM);

const SOURCE = [
  "name = _transaction_shipTo_t_company_name + status_t + _system_buyside_id;",
  "if (_flag_enabled) { name = name + \"x\"; }",
  "for line in transactionLine {",
  "  name = name + line._parent_doc_number + line._part_number;",
  "}",
  "return name;",
].join("\n");

const lists = (meta: ScriptMeta | null) => ({
  main: [...(meta?.mainDocAttributes ?? [])].sort(),
  sub: [...(meta?.subDocAttributes ?? [])].sort(),
  system: [...(meta?.systemAttributes ?? [])].sort(),
});
const RIGHT = {
  main: ["_transaction_shipTo_t_company_name", "status_t"],
  sub: ["_parent_doc_number", "_part_number"],
  system: ["_flag_enabled", "_system_buyside_id"],
};
const AI_WRITTEN = serializeMeta({
  ...createMetaTemplate("commerce", "check_c", "Check"),
  mainDocAttributes: ["_shipTo_t_company_name", "_parent_doc_number", "_system_buyside_id", "status_t"],
  subDocAttributes: ["_part_number", "_flag_enabled"],
});

const ENV = "/ws/Acme/DEV";
const CODE = `${ENV}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/check_c/check_c.bml`;
const META = CODE.replace(".bml", "-meta.json");

function indexWith(source: string, meta: string, system = true): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.upsertFile(CODE, source);
  index.upsertFile(META, meta);
  index.upsertFile(`${ENV}/metadata/oraclecpqo/attributes.json`, JSON.stringify(FILE));
  if (system) index.upsertFile(`${ENV}/metadata/system-attributes.json`, serializeSystemAttributes(SYSTEM));
  return index;
}
const diagnostics = (source: string, meta: string, system = true) => diagnose({ index: indexWith(source, meta, system), catalog, path: CODE, options: DEFAULT_OPTIONS });

test("header names that start with _ get the main document prefix; system, line-only and plain names do not", () => {
  assert.equal(bmlHeaderName("_shipTo_t_company_name", "transaction"), "_transaction_shipTo_t_company_name");
  assert.equal(bmlHeaderName("_transaction_total", "transaction"), "_transaction_transaction_total");
  assert.equal(bmlHeaderName("_customer_id", "quote"), "_quote_customer_id");
  assert.equal(bmlHeaderName("_document_number", "transaction"), "_transaction_document_number");
  assert.equal(bmlHeaderName("_system_buyside_id", "transaction"), "_system_buyside_id");
  assert.equal(bmlHeaderName("status_t", "transaction"), "status_t");
  assert.equal(bmlHeaderName("_parent_doc_number", "transaction"), null);
});

test("only the fetched list makes an attribute System, whatever its usageType says", () => {
  assert.deepEqual([...KNOWN.mainDoc].sort(), ["_transaction_document_number", "_transaction_shipTo_t_company_name", "_transaction_soldTo_t_city", "status_t"]);
  assert.deepEqual([...KNOWN.subDoc].sort(), ["_document_number", "_parent_doc_number", "_part_number", "netPrice_l"]);
  assert.deepEqual([...(KNOWN.system ?? [])].sort(), ["_flag_enabled", "_system_buyside_id"]);
});

test("before the system attributes are fetched, usageType System attributes are left unclassified", () => {
  const known = knownCommerceAttributesFrom(FILE);
  assert.equal(known.system, undefined);
  assert.deepEqual([...known.mainDoc].sort(), ["_transaction_document_number", "status_t"]);
  assert.ok(!known.mainDoc.has("_transaction_shipTo_t_company_name") && !known.subDoc.has("_part_number"));
  assert.ok(known.subDoc.has("_parent_doc_number"), "line-only attributes are always known");
  assert.deepEqual(correctPlacement("_flag_enabled", "mainDocAttributes", known, false), { name: "_flag_enabled", list: "mainDocAttributes" });
});

test("a new metadata file gets every attribute in the right list", () => {
  assert.deepEqual(lists(buildMetadata({ kind: "commerce", variableName: "check_c", source: SOURCE, knownAttributes: KNOWN })), RIGHT);
});

test("Save and Regenerate move misplaced attributes and use the BML name", () => {
  assert.deepEqual(lists(parseMeta(syncMetaText(AI_WRITTEN, SOURCE, KNOWN) ?? AI_WRITTEN).meta), RIGHT);
  assert.deepEqual(lists(parseMeta(regenerateMetaText(AI_WRITTEN, SOURCE, "commerce", "check_c", KNOWN)).meta), RIGHT);
});

test("Save keeps an entry nothing is known about, and one listed correctly on both levels", () => {
  const known = { mainDoc: new Set(["shared"]), subDoc: new Set(["shared"]), system: new Set<string>() };
  const meta = serializeMeta({ ...createMetaTemplate("commerce", "c_c", "C"), mainDocAttributes: ["shared", "arraySet_x"], subDocAttributes: ["shared"] });
  const synced = parseMeta(syncMetaText(meta, "return \"\";", known) ?? meta).meta;
  assert.deepEqual(lists(synced), { main: ["arraySet_x", "shared"], sub: ["shared"], system: [] });
});

test("diagnostics report each misplaced attribute, and nothing once the lists are right", () => {
  const found = diagnostics(SOURCE, AI_WRITTEN).filter((d) => d.code === "misplaced-attribute");
  assert.deepEqual(found.map((d) => d.data?.name).sort(), ["_flag_enabled", "_parent_doc_number", "_shipTo_t_company_name", "_system_buyside_id"]);
  const fixed = syncMetaText(AI_WRITTEN, SOURCE, KNOWN) ?? "";
  assert.deepEqual(diagnostics(SOURCE, fixed).filter((d) => d.code === "misplaced-attribute" || d.code === "missing-transaction-prefix"), []);
});

test("the quick fix moves the entry and removes the old one", () => {
  const diagnostic = diagnostics(SOURCE, AI_WRITTEN).find((d) => d.data?.name === "_shipTo_t_company_name");
  assert.ok(diagnostic !== undefined);
  const [fix] = quickFixesFor(diagnostic, CODE);
  const [, name, list, oldName, oldList] = fix.args;
  const updated = parseMeta(addAttributeToMetaText(AI_WRITTEN, name, list as "mainDocAttributes", { name: oldName, list: oldList as "mainDocAttributes" }) ?? "").meta;
  assert.ok(updated?.mainDocAttributes?.includes("_transaction_shipTo_t_company_name"));
  assert.ok(!updated?.mainDocAttributes?.includes("_shipTo_t_company_name"));
});

test("Save does not list a header attribute for a bare name that exists on both levels", () => {
  const file = { ...FILE, transaction: [...FILE.transaction, attr("_price_x")], transactionLine: [...FILE.transactionLine, attr("_price_x")] };
  const meta = serializeMeta(createMetaTemplate("commerce", "c_c", "C"));
  const synced = parseMeta(syncMetaText(meta, "return _price_x;", knownCommerceAttributesFrom(file, SYSTEM)) ?? meta).meta;
  assert.deepEqual(lists(synced), { main: [], sub: [], system: [] });
});

test("a system attribute returned under its BML name is not also a header attribute", () => {
  const system = [...SYSTEM, ...parseSystemAttributes([{ variableName: "_transaction_soldTo_t_city" }])];
  const split = splitAttributes(FILE, system);
  assert.ok(!split.header.some((a) => a.attribute.variableName === "_transaction_soldTo_t_city"));
  assert.ok(split.system.some((a) => a.variableName === "_transaction_soldTo_t_city"));
});

test("the quick fix leaves every other entry alone", () => {
  const meta = serializeMeta({ ...createMetaTemplate("commerce", "c_c", "C"), mainDocAttributes: ["_parent_doc_number", "_document_number"] });
  const fixed = addAttributeToMetaText(meta, "_parent_doc_number", "subDocAttributes", { name: "_parent_doc_number", list: "mainDocAttributes" }) ?? "";
  assert.deepEqual(lists(parseMeta(fixed).meta), { main: ["_document_number"], sub: ["_parent_doc_number"], system: [] });
});

test("a line-only attribute is never System, even when the server lists it", () => {
  assert.deepEqual(parseSystemAttributes([{ variableName: "_parent_doc_number" }, { variableName: "_document_number" }, { variableName: "_system_date" }]).map((a) => a.variableName), ["_system_date"]);
});

test("a _system_ name only attributes.json has is shown under System and in system-attributes.md", () => {
  const file = { ...FILE, transaction: [...FILE.transaction, attr("_system_extra")] };
  assert.deepEqual(environmentSystemAttributes(SYSTEM, [file, file]).map((a) => a.variableName).sort(), ["_flag_enabled", "_system_buyside_id", "_system_extra"]);
  assert.deepEqual(environmentSystemAttributes(null, [FILE]).map((a) => a.variableName), ["_system_buyside_id"]);
  assert.match(renderSystemAttributesMarkdown(analyzeSystemAttributes([], SYSTEM, null, [file])), /_system_extra/);
});

test("Ctrl+T finds a fetched system attribute once, in system-attributes.json", () => {
  const index = indexWith("return \"\";", AI_WRITTEN);
  index.upsertFile(`${ENV}/metadata/system-attributes.json`, serializeSystemAttributes([...SYSTEM, { variableName: "_system_api_only", label: "", description: "", type: null }]));
  for (const query of ["_system_api_only", "_flag_enabled"]) {
    const found = workspaceSymbols(index, { query });
    assert.deepEqual(found.map((i) => [i.name, i.process, i.path.split("/").pop()]), [[query, null, "system-attributes.json"]]);
    assert.ok(found[0].line > 0);
  }
});

test("the Metadata panel refuses a name in the wrong list or without its prefix", () => {
  const meta = createMetaTemplate("commerce", "c_c", "C");
  const add = (list: "mainDocAttributes" | "subDocAttributes", name: string) => addMetaEntry(meta, { kind: "commerce", list, name, knownAttributes: KNOWN });
  const error = (result: ReturnType<typeof add>): string => ("error" in result ? result.error : "");
  assert.match(error(add("mainDocAttributes", "_shipTo_t_company_name")), /_transaction_shipTo_t_company_name/);
  assert.match(error(add("mainDocAttributes", "_parent_doc_number")), /Line attribute/);
  assert.match(error(add("mainDocAttributes", "_flag_enabled")), /System attribute/);
  assert.match(error(add("subDocAttributes", "status_t")), /Header attribute/);
  assert.equal(error(add("mainDocAttributes", "_transaction_shipTo_t_company_name")), "");
  assert.equal(error(add("subDocAttributes", "_parent_doc_number")), "");
});

test("code that reads the attributes.json name is told the BML name; the line attribute and locals are not", () => {
  const meta = serializeMeta(createMetaTemplate("commerce", "check_c", "Check"));
  const [first, ...rest] = diagnostics("return _soldTo_t_city;", meta).filter((d) => d.code === "missing-transaction-prefix");
  assert.match(first.message, /'_transaction_soldTo_t_city'/);
  assert.equal(rest.length, 0);
  assert.ok(!diagnostics("_soldTo_t_city = \"a\";\nreturn _soldTo_t_city;", meta).some((d) => d.code === "missing-transaction-prefix"));
});

test("bare _parent_doc_number is an error, like _document_number", () => {
  const found = diagnostics("return _parent_doc_number;", serializeMeta(createMetaTemplate("commerce", "check_c", "Check")));
  assert.ok(found.some((d) => d.severity === "error" && d.message.includes("line._parent_doc_number")));
});

test("the attribute lookup returns the BML name and the exact list, for either spelling", () => {
  for (const query of ["_shipTo_t_company_name", "_transaction_shipTo_t_company_name"]) {
    const [match] = searchAttributes(FILE, new Map(), query, undefined, SYSTEM);
    assert.equal(match.variableName, "_transaction_shipTo_t_company_name");
    assert.equal(match.metaList, "mainDocAttributes");
    assert.equal(match.returnStringName, "_shipTo_t_company_name");
  }
  const parent = searchAttributes(FILE, new Map(), "_parent_doc_number", undefined, SYSTEM).filter((m) => m.variableName === "_parent_doc_number");
  assert.deepEqual(parent.map((m) => [m.level, m.metaList]), [["line", "subDocAttributes"]]);
  const [flag] = searchAttributes(FILE, new Map(), "_flag_enabled", "header", SYSTEM);
  assert.deepEqual([flag.level, flag.metaList], ["system", "systemAttributes"]);
  assert.equal(searchAttributes(FILE, new Map(), "_shipTo_t_company_name")[0].metaList, null, "not known before Step 3");
});

test("hover shows the BML name, its list and the attributes.json name", () => {
  const source = "return _transaction_shipTo_t_company_name;";
  const index = indexWith(source, serializeMeta(createMetaTemplate("commerce", "check_c", "Check")));
  const ctx = createScriptContext({ index, catalog, path: CODE, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  const markdown = hoverAt(ctx, source.indexOf("shipTo"))?.markdown ?? "";
  assert.match(markdown, /header attribute/);
  assert.match(markdown, /Name in attributes\.json.*_shipTo_t_company_name/);
  assert.match(markdown, /Add to mainDocAttributes/);
});

test("the index follows system-attributes.json when it is added and removed", () => {
  const index = indexWith("return \"\";", AI_WRITTEN, false);
  assert.equal(index.lookupCommerceAttribute(CODE, "_transaction_flag_enabled")?.unclassified, true);
  index.upsertFile(`${ENV}/metadata/system-attributes.json`, serializeSystemAttributes(SYSTEM));
  assert.equal(index.lookupCommerceAttribute(CODE, "_flag_enabled")?.scope, "systemAttributes");
  index.removeFile(`${ENV}/metadata/system-attributes.json`);
  assert.equal(index.systemAttributes(CODE), undefined);
});

test("return strings keep the attributes.json spelling", () => {
  const index = indexWith("return \"\";", AI_WRITTEN);
  assert.equal(index.lookupReturnStringAttribute(CODE, "_shipTo_t_company_name", "mainDocAttributes")?.dataName, "_shipTo_t_company_name");
  assert.ok(!index.returnStringAttributes(CODE, "mainDocAttributes").some((e) => e.dataName === "_document_number"));
});

test("the Explorer lists each attribute under one node", () => {
  const { header, line } = explorerAttributes(FILE, SYSTEM);
  assert.deepEqual(header.map((a) => a.variableName).sort(), ["_transaction_document_number", "_transaction_shipTo_t_company_name", "_transaction_soldTo_t_city", "status_t"]);
  assert.deepEqual(line.map((a) => a.variableName).sort(), ["_document_number", "_parent_doc_number", "_part_number", "netPrice_l"]);
  assert.equal(splitAttributes(FILE, SYSTEM).system.length, 2);
});

test("the API response may be a plain array or an items page; anything else is refused", () => {
  assert.equal(systemAttributesPage([{ variableName: "a" }])?.items.length, 1);
  assert.deepEqual(systemAttributesPage({ items: [], hasMore: true }), { items: [], hasMore: true });
  for (const bad of [null, "x", {}, { error: "no" }]) assert.equal(systemAttributesPage(bad), null);
  assert.deepEqual(parseSystemAttributes([null, {}, { variableName: " a ", type: { displayValue: "Text" } }, { variableName: "a" }]), [{ variableName: "a", label: "", description: "", type: "Text" }]);
});

test("system-attributes.json round-trips; a missing, broken or empty file counts as not fetched", () => {
  assert.deepEqual(parseSystemAttributesJson(serializeSystemAttributes(SYSTEM)), SYSTEM);
  for (const bad of [null, "{", "[]", serializeSystemAttributes([])]) assert.equal(parseSystemAttributesJson(bad), null);
});

test("system-attributes.md lists every attribute with usage, and keeps edited descriptions", () => {
  const first = renderSystemAttributesMarkdown(analyzeSystemAttributes([{ bml: "x = _flag_enabled;" }], SYSTEM, null));
  assert.equal(parseCommonVariables(first).get("system:_flag_enabled")?.usedIn, 1);
  assert.equal(parseCommonVariables(first).get("system:_system_buyside_id")?.usedIn, 0);
  const again = renderSystemAttributesMarkdown(analyzeSystemAttributes([], SYSTEM, first.replace("| Flag | 1 |", "| My note | 1 |")));
  assert.equal(parseCommonVariables(again).get("system:_flag_enabled")?.userDescription, "My note");
});

test("common-variables.md uses BML names, leaves out system attributes and keeps a description saved under the old name", () => {
  const old = "## Header (transaction) Variables\n\n| Variable Name | Label | Type | Description | User Description | Used In |\n| --- | --- | --- | --- | --- | --- |\n| `_shipTo_t_company_name` | x | Text |  | Ship-to company | 3 |\n";
  const result = analyzeEnvironmentVariables([{ bml: SOURCE }], FILE, old, SYSTEM);
  assert.deepEqual(result.header.map((r) => r.variableName), ["_transaction_shipTo_t_company_name", "status_t"]);
  assert.equal(result.header[0].userDescription, "Ship-to company");
});

test("the rules and the metadata topic agree on where attributes go", () => {
  const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  for (const path of ["resources/ai/bml.instructions.md", "resources/topics/03-meta-json.md"]) {
    const text = read(path);
    assert.match(text, /system-attributes\.md/, path);
    assert.match(text, /`_shipTo_t_company_name`[^\n]*`_transaction_shipTo_t_company_name`/, path);
    assert.match(text, /`_parent_doc_number`[^\n]*line-only/, path);
    assert.doesNotMatch(text, /when its `usageType` in `attributes\.json` is `"System"`/, path);
  }
});
