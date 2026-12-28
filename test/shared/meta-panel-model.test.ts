import { test } from "node:test";
import assert from "node:assert/strict";
import { addMetaEntry, applyFormFields, availableLibraries, buildMetaPanelModel, isMetadataFormMessage, removeMetaEntry } from "../../src/shared/meta-panel-model.ts";
import type { LibraryList, EditableSection, MetaPanelModel } from "../../src/shared/meta-panel-model.ts";
import { regenerateMetaText, syncMetaText } from "../../src/shared/meta-actions.ts";
import { createMetaTemplate, parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import type { ScriptMeta } from "../../src/shared/meta.ts";

const KNOWN = { mainDoc: new Set(["orderType_t", "currency_t", "_document_number", "_shared_attr"]), subDoc: new Set(["netPrice_l", "qty_l", "_document_number", "_shared_attr"]) };
const SOURCE = [
  "for line in transactionLine {",
  "  total = total + line.netPrice_l;",
  "}",
  'x = util.formatMoney(total) + orderType_t + _system_user_login;',
  "return x;",
].join("\n");

function commerceMeta(overrides: Partial<ScriptMeta> = {}): ScriptMeta {
  return { ...createMetaTemplate("commerce", "pricing", "Pricing"), ...overrides };
}

function section(model: MetaPanelModel, list: EditableSection["list"]): EditableSection {
  const found = model.sections.find((s) => s.list === list);
  assert.ok(found, `missing section ${list}`);
  return found;
}

const LIBRARIES = ["util.formatMoney", "util.lookupRate", "commerce.pricing", "commerce.taxes"];

test("a commerce model marks the entries the code uses and offers the rest of attributes.json", () => {
  const meta = commerceMeta({ mainDocAttributes: ["orderType_t", "stale_t"], subDocAttributes: ["netPrice_l"], libraryFunctions: ["util.formatMoney"] });
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: SOURCE, knownAttributes: KNOWN, libraries: LIBRARIES });
  assert.deepEqual(section(model, "mainDocAttributes").entries, [{ name: "orderType_t", used: true }, { name: "stale_t", used: false }]);
  assert.deepEqual(section(model, "subDocAttributes").entries, [{ name: "netPrice_l", used: true }]);
  assert.deepEqual(section(model, "libraryFunctions").entries, [{ name: "util.formatMoney", used: true }]);
  assert.deepEqual(section(model, "subDocAttributes").choices, ["_document_number", "_shared_attr", "qty_l"]);
  assert.equal(model.attributesKnown, true);
});

test("an attribute with the name of a parameter is not marked as used when the script assigns that name", () => {
  const meta = commerceMeta({ parameters: [{ name: "currency_t", type: "String" }], mainDocAttributes: ["currency_t", "orderType_t"] });
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: 'currency_t = "EUR";\norderType_t = currency_t;\nreturn "";', knownAttributes: KNOWN, libraries: [] });
  assert.deepEqual(section(model, "mainDocAttributes").entries, [{ name: "currency_t", used: false }, { name: "orderType_t", used: true }]);
});

test("the header dropdown never offers _document_number", () => {
  const model = buildMetaPanelModel({ meta: commerceMeta(), kind: "commerce", source: "", knownAttributes: KNOWN, libraries: [] });
  assert.deepEqual(section(model, "mainDocAttributes").choices, ["_shared_attr", "currency_t", "orderType_t"]);
});

test("the library dropdown leaves out the script itself and libraries already listed", () => {
  const meta = commerceMeta({ libraryFunctions: ["util.formatMoney"] });
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: "", knownAttributes: KNOWN, libraries: LIBRARIES });
  assert.deepEqual(section(model, "libraryFunctions").choices, ["commerce.taxes", "util.lookupRate"]);
});

test("a commerce model lists the system attributes in the file, marks the used ones and offers the rest", () => {
  const meta = commerceMeta({ systemAttributes: ["_system_stale", "_system_user_login"] });
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: SOURCE, knownAttributes: KNOWN, systemNames: ["_system_user_login", "_system_date", "_document_number"], libraries: [] });
  assert.deepEqual(section(model, "systemAttributes").entries, [{ name: "_system_stale", used: false }, { name: "_system_user_login", used: true }]);
  assert.deepEqual(section(model, "systemAttributes").choices, ["_system_date"]);
});

test("a util model has the libraries and the system attributes, and offers only what a util library may use", () => {
  const meta = { ...createMetaTemplate("util", "calc", "Calc"), attributes: ["_company_name", "_old_name"] };
  const model = buildMetaPanelModel({ meta, kind: "util", source: "return _company_name + util.lookupRate();", systemNames: ["_system_date"], libraries: ["util.lookupRate", "util.calc"] });
  assert.deepEqual(model.sections.map((s) => s.list), ["attributes", "libraryFunctions"]);
  assert.deepEqual(section(model, "libraryFunctions").choices, ["util.lookupRate"]);
  assert.deepEqual(section(model, "attributes").entries, [{ name: "_company_name", used: true }, { name: "_old_name", used: false }]);
  assert.deepEqual(section(model, "attributes").choices, ["_system_date"]);
});

test("system attributes can be added and removed by hand, and a save or Regenerate keeps them", () => {
  const known = { ...KNOWN, system: new Set(["_system_date"]) };
  const added = addMetaEntry(commerceMeta(), { kind: "commerce", list: "systemAttributes", name: "_system_date", knownAttributes: known });
  assert.ok("meta" in added);
  assert.deepEqual(added.meta.systemAttributes, ["_system_date"]);
  const text = serializeMeta(added.meta);
  assert.deepEqual(parseMeta(syncMetaText(text, 'return "";', known) ?? text).meta?.systemAttributes, ["_system_date"]);
  assert.deepEqual(parseMeta(regenerateMetaText(text, 'return "";', "commerce", "pricing", known)).meta?.systemAttributes, ["_system_date"]);
  const removed = removeMetaEntry(added.meta, { list: "systemAttributes", name: "_system_date", used: new Set() });
  assert.ok("meta" in removed);
  assert.deepEqual(removed.meta.systemAttributes, []);
  const util = addMetaEntry(createMetaTemplate("util", "calc", "Calc"), { kind: "util", list: "attributes", name: "_company_name" });
  assert.ok("meta" in util);
  assert.deepEqual(util.meta.attributes, ["_company_name"]);
});

test("a wrong name does not get stuck in the system list", () => {
  const known = { ...KNOWN, system: new Set(["_special"]) };
  const refused = addMetaEntry(commerceMeta(), { kind: "commerce", list: "systemAttributes", name: "total", knownAttributes: known });
  assert.deepEqual(refused, { error: "total is not a system attribute of this environment. If it is new in CPQ, run Fetch system attributes again." });
  const meta = commerceMeta({ systemAttributes: ["total", "_special"] });
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: "total = _special; return total;", knownAttributes: known, libraries: [] });
  assert.deepEqual(section(model, "systemAttributes").entries, [{ name: "total", used: false }, { name: "_special", used: true }]);
});

test("the system list refuses names that belong elsewhere", () => {
  const add = (kind: "util" | "commerce", list: LibraryList, name: string) => addMetaEntry(kind === "util" ? createMetaTemplate("util", "calc", "Calc") : commerceMeta(), { kind, list, name, knownAttributes: KNOWN });
  assert.deepEqual(add("commerce", "systemAttributes", "orderType_t"), { error: "orderType_t is a Header attribute." });
  assert.deepEqual(add("commerce", "systemAttributes", "_document_number"), { error: "_document_number is a Line attribute." });
  assert.deepEqual(add("commerce", "mainDocAttributes", "_system_date"), { error: "_system_date is a System attribute." });
  assert.deepEqual(add("util", "attributes", "orderType_t"), { error: "A util library can only use system attributes, such as _system_date. orderType_t is not one." });
  assert.deepEqual(add("util", "attributes", "_document_number"), { error: "A util library can only use system attributes, such as _system_date. _document_number is not one." });
  assert.deepEqual(add("commerce", "attributes", "_system_date"), { error: "Commerce libraries have no such list." });
});

test("without attributes.json the attribute dropdowns are empty and the model says so", () => {
  const model = buildMetaPanelModel({ meta: commerceMeta(), kind: "commerce", source: "", libraries: [] });
  assert.equal(model.attributesKnown, false);
  assert.deepEqual(section(model, "mainDocAttributes").choices, []);
});

test("availableLibraries lists util libraries and, for commerce scripts, the same process's commerce libraries", () => {
  const paths = [
    "c:/ws/Acme/DEV/developerTools/bmlLibrary/formatMoney/formatMoney.bml",
    "c:/ws/Acme/DEV/commerceAndDocuments/processDefinition/quote/transaction/libraries/taxes/taxes.bml",
    "c:/ws/Acme/DEV/commerceAndDocuments/processDefinition/other/transaction/libraries/ship/ship.bml",
    "c:/ws/Acme/DEV/commerceAndDocuments/processDefinition/quote/transaction/libraries/pricing/pricing.bml",
    "c:/ws/Acme/DEV/scratch/loose.bml",
  ];
  assert.deepEqual(availableLibraries(paths, { kind: "commerce", process: "quote", self: "commerce.pricing" }), ["commerce.taxes", "util.formatMoney"]);
  assert.deepEqual(availableLibraries(paths, { kind: "util", process: null, self: "util.calc" }), ["util.formatMoney"]);
});

test("addMetaEntry appends a typed name that attributes.json does not know", () => {
  const result = addMetaEntry(commerceMeta(), { kind: "commerce", list: "mainDocAttributes", name: " custom_t ", knownAttributes: KNOWN });
  assert.ok("meta" in result);
  assert.deepEqual(result.meta.mainDocAttributes, ["custom_t"]);
});

test("addMetaEntry accepts a name attributes.json lists at both levels on either level", () => {
  const result = addMetaEntry(commerceMeta(), { kind: "commerce", list: "mainDocAttributes", name: "_shared_attr", knownAttributes: KNOWN });
  assert.ok("meta" in result);
});

test("addMetaEntry refuses a name that belongs to the other level", () => {
  const onHeader = addMetaEntry(commerceMeta(), { kind: "commerce", list: "mainDocAttributes", name: "netPrice_l", knownAttributes: KNOWN });
  assert.deepEqual(onHeader, { error: "netPrice_l is a Line attribute." });
  const onLine = addMetaEntry(commerceMeta(), { kind: "commerce", list: "subDocAttributes", name: "orderType_t", knownAttributes: KNOWN });
  assert.deepEqual(onLine, { error: "orderType_t is a Header attribute." });
});

test("addMetaEntry never adds _document_number to the header, even without attributes.json", () => {
  const result = addMetaEntry(commerceMeta(), { kind: "commerce", list: "mainDocAttributes", name: "_document_number" });
  assert.deepEqual(result, { error: "_document_number is a Line attribute." });
});

test("addMetaEntry refuses duplicates, bad names and lists the script kind does not have", () => {
  const meta = commerceMeta({ libraryFunctions: ["util.formatMoney"] });
  assert.deepEqual(addMetaEntry(meta, { kind: "commerce", list: "libraryFunctions", name: "util.formatMoney" }), { error: "util.formatMoney is already listed." });
  assert.deepEqual(addMetaEntry(meta, { kind: "commerce", list: "libraryFunctions", name: "formatMoney" }), { error: "Enter a library as util.<name> or commerce.<name>." });
  assert.deepEqual(addMetaEntry(meta, { kind: "commerce", list: "mainDocAttributes", name: "bad name" }), { error: "'bad name' is not a valid attribute name." });
  assert.deepEqual(addMetaEntry(meta, { kind: "commerce", list: "mainDocAttributes", name: "" }), { error: "Enter a name to add." });
  const util = createMetaTemplate("util", "calc", "Calc");
  assert.deepEqual(addMetaEntry(util, { kind: "util", list: "libraryFunctions", name: "commerce.taxes" }), { error: "A util library cannot call commerce libraries." });
  assert.deepEqual(addMetaEntry(util, { kind: "util", list: "mainDocAttributes", name: "x_t" }), { error: "Util libraries have no Header attributes." });
  assert.deepEqual(addMetaEntry(util, { kind: "util", list: "subDocAttributes", name: "x_l" }), { error: "Util libraries have no Line attributes." });
});

test("isMetadataFormMessage accepts the messages the page sends and rejects anything else", () => {
  for (const message of [
    { type: "add", list: "mainDocAttributes", name: "x" },
    { type: "remove", list: "libraryFunctions", name: "util.a" },
    { type: "add", list: "systemAttributes", name: "_system_date" },
    { type: "remove", list: "attributes", name: "_company_name" },
    { type: "setFields", fields: {} },
    { type: "generate" },
    { type: "openText" },
  ]) {
    assert.equal(isMetadataFormMessage(message), true, JSON.stringify(message));
  }
  for (const message of [null, "add", { type: "add", list: "parameters", name: "x" }, { type: "remove", list: "mainDocAttributes" }, { type: "save" }]) {
    assert.equal(isMetadataFormMessage(message), false, JSON.stringify(message));
  }
});

test("removeMetaEntry removes an unused entry and refuses one the code uses", () => {
  const meta = commerceMeta({ mainDocAttributes: ["orderType_t", "stale_t"] });
  const removed = removeMetaEntry(meta, { list: "mainDocAttributes", name: "stale_t", used: new Set(["orderType_t"]) });
  assert.ok("meta" in removed);
  assert.deepEqual(removed.meta.mainDocAttributes, ["orderType_t"]);
  const refused = removeMetaEntry(meta, { list: "mainDocAttributes", name: "orderType_t", used: new Set(["orderType_t"]) });
  assert.deepEqual(refused, { error: "orderType_t is used in the code. Remove it from the code first." });
});

test("applyFormFields updates name, description, return type and parameters and drops unnamed parameters", () => {
  const fields = { name: "Pricing 2", description: "d", returnType: "Float", parameters: [{ name: "qty", type: "Integer" }, { name: "", type: "String" }] };
  const result = applyFormFields(commerceMeta({ libraryFunctions: ["util.a"] }), fields);
  assert.ok("meta" in result);
  assert.equal(result.meta.name, "Pricing 2");
  assert.equal(result.meta.returnType, "Float");
  assert.deepEqual(result.meta.parameters, [{ name: "qty", type: "Integer" }]);
  assert.deepEqual(result.meta.libraryFunctions, ["util.a"]);
});

test("applyFormFields changes only the fields it is sent, so other changes to the file are kept", () => {
  const meta = commerceMeta({ name: "Pricing", parameters: [{ name: "addedByQuickFix", type: "String" }] });
  const described = applyFormFields(meta, { description: "new text" });
  assert.ok("meta" in described);
  assert.equal(described.meta.description, "new text");
  assert.equal(described.meta.name, "Pricing");
  assert.deepEqual(described.meta.parameters, [{ name: "addedByQuickFix", type: "String" }]);
  const params = applyFormFields(meta, { parameters: [{ name: "qty", type: "Integer" }] });
  assert.ok("meta" in params);
  assert.deepEqual(params.meta.parameters, [{ name: "qty", type: "Integer" }]);
  assert.equal(params.meta.name, "Pricing");
});

test("applyFormFields rejects malformed input from the page", () => {
  const error = { error: "The form sent fields in an unexpected format." };
  assert.deepEqual(applyFormFields(commerceMeta(), { name: 1 }), error);
  assert.deepEqual(applyFormFields(commerceMeta(), { parameters: [{ name: "a" }] }), error);
  assert.deepEqual(applyFormFields(commerceMeta(), {}), error);
  assert.deepEqual(applyFormFields(commerceMeta(), { variableName: "other" }), error);
  assert.deepEqual(applyFormFields(commerceMeta(), null), error);
});
