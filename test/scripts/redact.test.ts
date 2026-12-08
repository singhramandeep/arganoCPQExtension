import { test } from "node:test";
import assert from "node:assert/strict";
import { createRedactor } from "../../scripts/redaction/redact.ts";

const keep = new Set(["json", "jsonput", "dict", "put", "get", "string", "integer", "isnull", "bmql", "transactionline", "urldata"]);

test("identifiers are mapped consistently; Oracle names, keywords and system variables are kept", () => {
  const r = createRedactor({ keepNames: keep });
  const out = r.redactBml("fabricTier = isnull(x) ; for row in transactionLine { put(fabricTier, row._document_number); }");
  assert.match(out, /^id_001 = isnull\(id_002\) ; for id_003 in transactionLine \{ put\(id_001, id_003\._document_number\); \}$/);
});

test("kept-name check ignores case so ISNULL / isNULL match the catalog", () => {
  const r = createRedactor({ keepNames: keep });
  assert.equal(r.redactBml("a = ISNULL(b); c = isNULL(b);"), "id_001 = ISNULL(id_002); id_003 = isNULL(id_002);");
});

test("string literals are replaced except neutral tokens", () => {
  const r = createRedactor({ keepNames: keep });
  const out = r.redactBml('x = "Universal Furniture"; y = "|"; z = "application/json"; w = "Universal Furniture"; e = "";');
  assert.equal(out, 'id_001 = "str_001"; id_002 = "|"; id_003 = "application/json"; id_004 = "str_001"; id_005 = "";');
});

test("escaped quotes inside strings do not break scanning", () => {
  const r = createRedactor({ keepNames: keep });
  assert.equal(r.redactBml('a = "say \\"hi\\" Acme"; b = 1;'), 'id_001 = "str_001"; id_002 = 1;');
});

test("comments are replaced and the line structure is preserved", () => {
  const r = createRedactor({ keepNames: keep });
  const out = r.redactBml("// Added by John for Acme\nx = 1; /* multi\n * line Acme\n */\ny = 2;");
  assert.equal(out, "// redacted\nid_001 = 1; /* redacted\n * redacted\n */\nid_002 = 2;");
});

test("generated header lines are mapped, not blanked", () => {
  const r = createRedactor({ keepNames: keep });
  const out = r.redactBml("// NAME: Acme Pricing\n// VARNAME: acmePricing\n// PARAM: acmeId (String)\n// IMPORT: AcmeLib (Library Function)\n// RETURN: String\nreturn acmeId;");
  const lines = out.split("\n");
  assert.match(lines[0], /^\/\/ NAME: str_\d+$/);
  assert.equal(lines[1], "// VARNAME: id_001");
  assert.equal(lines[2], "// PARAM: id_002 (String)");
  assert.equal(lines[3], "// IMPORT: id_003 (Library Function)");
  assert.equal(lines[4], "// RETURN: String");
  assert.equal(lines[5], "return id_002;");
});

test("util./commerce. call targets use the same mapping as script names", () => {
  const r = createRedactor({ keepNames: keep });
  const out = r.redactBml("a = util.acmePricing(1); b = commerce.acmePricing();");
  assert.equal(out, "id_001 = util.id_002(1); id_003 = commerce.id_002();");
});

test("verifyNoLeaks reports original words that survive redaction", () => {
  const r = createRedactor({ keepNames: keep });
  r.redactBml('fabricTierDetails = "Leather Sofa";');
  assert.deepEqual(r.findLeaks("id_001 = \"str_001\";"), []);
  assert.deepEqual(r.findLeaks("fabricTierDetails leaked"), ["fabricTierDetails"]);
});

test("redactMeta maps names, descriptions, parameters and attribute lists", () => {
  const r = createRedactor({ keepNames: keep });
  r.redactBml("acmeLib(acmeParam);");
  const meta = r.redactMeta({
    name: "Acme Lib",
    variableName: "acmeLib",
    description: "Does Acme things",
    libraryFunctions: ["util.acmeLib", "commerce.other"],
    returnType: "String",
    parameters: [{ name: "acmeParam", type: "String" }],
    attributes: ["_company_name", "acmeAttr_t"],
  });
  assert.equal(meta.variableName, "id_001");
  assert.match(String(meta.name), /^str_\d+$/);
  assert.match(String(meta.description), /^str_\d+$/);
  assert.deepEqual(meta.libraryFunctions, ["util.id_001", "commerce.id_003"]);
  assert.deepEqual(meta.parameters, [{ name: "id_002", type: "String" }]);
  assert.deepEqual(meta.attributes, ["_company_name", "id_004"]);
  assert.equal(meta.returnType, "String");
});
