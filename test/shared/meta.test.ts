import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import {
  addMissingLibraryFunctions,
  createMetaTemplate,
  missingLibraryFunctions,
  metaFromHeader,
  parseMeta,
  serializeMeta,
  suggestParameters,
  syncDerivedFields,
} from "../../src/shared/meta.ts";

const UTIL_JSON = JSON.stringify({
  name: "Get Template",
  variableName: "oRCL_INT_GetTemplates",
  description: "d",
  libraryFunctions: ["util.a", "util.b"],
  returnType: "String",
  parameters: [{ name: "system", type: "String" }],
  attributes: ["_company_name"],
});

test("parseMeta reads a util meta file", () => {
  const { meta, errors } = parseMeta(UTIL_JSON);
  assert.deepEqual(errors, []);
  assert.equal(meta?.variableName, "oRCL_INT_GetTemplates");
  assert.deepEqual(meta?.libraryFunctions, ["util.a", "util.b"]);
  assert.deepEqual(meta?.parameters, [{ name: "system", type: "String" }]);
  assert.deepEqual(meta?.attributes, ["_company_name"]);
});

test("parseMeta reads commerce attribute lists", () => {
  const { meta } = parseMeta(JSON.stringify({ name: "n", variableName: "v", description: "", libraryFunctions: [], returnType: "String", parameters: [], mainDocAttributes: ["status_t"], subDocAttributes: ["status_l"], systemAttributes: ["_system_x"] }));
  assert.deepEqual(meta?.mainDocAttributes, ["status_t"]);
  assert.deepEqual(meta?.subDocAttributes, ["status_l"]);
  assert.deepEqual(meta?.systemAttributes, ["_system_x"]);
});

test("parseMeta reports invalid JSON and missing fields with meaningful messages", () => {
  assert.match(parseMeta("{not json").errors[0], /not valid JSON/i);
  const missing = parseMeta(JSON.stringify({ name: "x" }));
  assert.equal(missing.meta, null);
  assert.ok(missing.errors.some((e) => e.includes("variableName")));
  const badParam = parseMeta(JSON.stringify({ name: "n", variableName: "v", returnType: "String", parameters: [{ name: 1 }] }));
  assert.ok(badParam.errors.some((e) => e.includes("parameters[0]")));
});

test("metaFromHeader reads the pull tool's generated header comment", () => {
  const header = metaFromHeader("// NAME: Get Template\n// VARNAME: GetTemplate\n// PARAM: system (String)\n// PARAM: params (String Dictionary)\n// IMPORT: GetTemplateLocation (Library Function)\n// RETURN: String\n\nx = 1;");
  assert.equal(header.name, "Get Template");
  assert.equal(header.variableName, "GetTemplate");
  assert.deepEqual(header.parameters, [{ name: "system", type: "String" }, { name: "params", type: "String Dictionary" }]);
  assert.equal(header.returnType, "String");
});

test("suggestParameters returns free variables for util scripts (not assigned, not system, not known)", () => {
  const program = parse("total = price * qty; for r in rows { total = total + r; } x = _system_buyside_id; return total;").program;
  assert.deepEqual(suggestParameters(program), ["price", "qty", "rows"]);
});

test("syncDerivedFields updates libraryFunctions and system attributes from the code", () => {
  const program = parse("a = util.second(1); b = commerce.first(); c = util.second(2); d = _system_current_step_var;").program;
  const before = createMetaTemplate("commerce", "demo", "Demo");
  const after = syncDerivedFields(before, program);
  assert.deepEqual(after.libraryFunctions, ["commerce.first", "util.second"]);
  assert.deepEqual(after.systemAttributes, ["_system_current_step_var"]);
  assert.deepEqual(before.libraryFunctions, [], "input is not mutated");
});

test("missingLibraryFunctions lists called libraries that the meta file does not declare", () => {
  const program = parse("a = util.one(); b = commerce.two(); c = util.one();").program;
  const meta = { ...createMetaTemplate("util", "u", "U"), libraryFunctions: ["util.one", "util.unusedButDeclared"] };
  assert.deepEqual(missingLibraryFunctions(meta, program), ["commerce.two"]);
});

test("addMissingLibraryFunctions keeps declared entries (even unused) and appends the missing ones", () => {
  const program = parse("a = util.one(); b = commerce.two();").program;
  const meta = { ...createMetaTemplate("util", "u", "U"), libraryFunctions: ["util.unusedButDeclared"] };
  assert.deepEqual(addMissingLibraryFunctions(meta, program).libraryFunctions, ["util.unusedButDeclared", "commerce.two", "util.one"]);
});

test("syncDerivedFields puts _-prefixed names in util 'attributes'", () => {
  const program = parse("a = _company_name;").program;
  const after = syncDerivedFields(createMetaTemplate("util", "u", "U"), program);
  assert.deepEqual(after.attributes, ["_company_name"]);
});

test("createMetaTemplate and serializeMeta produce the pull tool's file shape", () => {
  const util = createMetaTemplate("util", "myUtil", "My Util");
  assert.deepEqual(Object.keys(util), ["name", "variableName", "description", "libraryFunctions", "returnType", "parameters", "attributes"]);
  const commerce = createMetaTemplate("commerce", "myCommerce", "My Commerce");
  assert.deepEqual(Object.keys(commerce), ["name", "variableName", "description", "libraryFunctions", "returnType", "parameters", "subDocAttributes", "mainDocAttributes", "systemAttributes"]);
  assert.ok(serializeMeta(util).endsWith("\n"));
  assert.deepEqual(JSON.parse(serializeMeta(util)), util);
});
