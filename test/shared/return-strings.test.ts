import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { overwrittenReturnStringWrites, returnStringWrites } from "../../src/shared/return-strings.ts";
import type { Program } from "../../src/shared/ast.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const SCRIPT = `${ENV}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc.bml`;
const attr = (variableName: string) => ({ variableName, label: variableName, description: "", userDefault: null, type: "Currency", usageType: "Standard", dateModified: null });
const ATTRS = JSON.stringify({
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("netPrice_t"), attr("discount")],
  transactionLine: [attr("discount"), attr("holdCode_l")],
});

function indexFor(code: string, withAttrs = true): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  if (withAttrs) index.upsertFile(`${ENV}/metadata/oraclecpqo/attributes.json`, ATTRS);
  index.upsertFile(SCRIPT, code);
  return index;
}

function programOf(code: string): Program {
  const program = indexFor(code, false).parseOf(SCRIPT)?.program;
  if (program === undefined) throw new Error("no parse");
  return program;
}

function diagnosticsOf(code: string, withAttrs = true) {
  return diagnose({ path: SCRIPT, index: indexFor(code, withAttrs), catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code.startsWith("return-string"));
}

test("return string writes are found for 1~ header, n~ line, sbappend multi-arg, and + concatenation", () => {
  const code = `sbappend(retVal, "1~netPrice_t~" + a + "|");\nsbappend(retVal, l._document_number, "~holdCode_l~" + b + "|");\nretVal = retVal + "2~holdCode_l~" + c + "|";\n`;
  const writes = returnStringWrites(programOf(code)).map((w) => ({ scope: w.scope, name: w.name, text: code.slice(w.start, w.end) }));
  assert.deepEqual(writes, [
    { scope: "header", name: "netPrice_t", text: "netPrice_t" },
    { scope: "line", name: "holdCode_l", text: "holdCode_l" },
    { scope: "line", name: "holdCode_l", text: "holdCode_l" },
  ]);
});

test("strings that only look like return strings produce no writes", () => {
  const code = `x = "1~";\ny = "abc~netPrice_t~";\nz = "0~netPrice_t~";\nsbappend(retVal, "~holdCode_l~");\nw = "|";\n`;
  assert.deepEqual(returnStringWrites(programOf(code)), []);
});

test("an earlier write to the same attribute in the same flow is reported as overwritten", () => {
  const code = `sbappend(retVal, "1~netPrice_t~" + a + "|");\nsbappend(retVal, "1~netPrice_t~" + b + "|");\n`;
  const overwritten = overwrittenReturnStringWrites(programOf(code));
  assert.equal(overwritten.length, 1);
  assert.equal(overwritten[0].start, code.indexOf("netPrice_t"));
});

test("if and else branches setting the same attribute are not overwritten writes", () => {
  const code = `if (c) { sbappend(retVal, "1~netPrice_t~" + a + "|"); } else { sbappend(retVal, "1~netPrice_t~" + b + "|"); }\n`;
  assert.deepEqual(overwrittenReturnStringWrites(programOf(code)), []);
});

test("a header and a line write to the same name are different attributes", () => {
  const code = `sbappend(retVal, "1~discount~" + a + "|");\nsbappend(retVal, "2~discount~" + b + "|");\n`;
  assert.deepEqual(overwrittenReturnStringWrites(programOf(code)), []);
});

test("a line attribute written with the header number is a scope warning", () => {
  const diags = diagnosticsOf(`sbappend(retVal, "1~holdCode_l~" + a + "|");\nreturn retVal;\n`);
  assert.deepEqual(diags.map((d) => d.code), ["return-string-scope"]);
  assert.equal(diags[0].severity, "warning");
});

test("a header attribute written after a line document number is a scope warning", () => {
  const diags = diagnosticsOf(`sbappend(retVal, l._document_number, "~netPrice_t~" + a + "|");\nreturn retVal;\n`);
  assert.deepEqual(diags.map((d) => d.code), ["return-string-scope"]);
});

test("an attribute missing from attributes.json and the meta file is an unknown warning", () => {
  const diags = diagnosticsOf(`sbappend(retVal, "1~fooBar_t~" + a + "|");\nreturn retVal;\n`);
  assert.deepEqual(diags.map((d) => d.code), ["return-string-unknown"]);
});

test("unknown attribute warnings only run when attributes.json is loaded", () => {
  assert.deepEqual(diagnosticsOf(`sbappend(retVal, "1~fooBar_t~" + a + "|");\nreturn retVal;\n`, false), []);
});

test("a valid header write produces no return string diagnostics", () => {
  assert.deepEqual(diagnosticsOf(`sbappend(retVal, "1~netPrice_t~" + a + "|");\nreturn retVal;\n`), []);
});

test("an overwritten write gets an overwritten warning on the earlier occurrence", () => {
  const code = `sbappend(retVal, "1~netPrice_t~" + a + "|");\nsbappend(retVal, "1~netPrice_t~" + b + "|");\nreturn retVal;\n`;
  const diags = diagnosticsOf(code);
  assert.deepEqual(diags.map((d) => d.code), ["return-string-overwritten"]);
  assert.equal(diags[0].start, code.indexOf("netPrice_t"));
});

test("if, elif and else branches setting the same attribute raise no return string warning", () => {
  const code = `if (a) { sbappend(retVal, "1~netPrice_t~" + x + "|"); } elif (b) { sbappend(retVal, "1~netPrice_t~" + y + "|"); } else { sbappend(retVal, "1~netPrice_t~" + z + "|"); }\nreturn retVal;\n`;
  assert.deepEqual(diagnosticsOf(code), []);
});

test("a header and a line write to the same name raise no return string warning", () => {
  const code = `sbappend(retVal, "1~discount~" + a + "|");\nsbappend(retVal, "2~discount~" + b + "|");\nreturn retVal;\n`;
  assert.deepEqual(diagnosticsOf(code), []);
});
