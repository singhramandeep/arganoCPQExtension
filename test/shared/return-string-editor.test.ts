import { test } from "node:test";
import assert from "node:assert/strict";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { semanticTokensOf } from "../../src/shared/features/semantic-tokens.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const SCRIPT = `${ENV}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc.bml`;
const attr = (variableName: string) => ({ variableName, label: variableName, description: "", userDefault: null, type: "Currency", usageType: "Standard", dateModified: null });
const ATTRS = JSON.stringify({
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("netPrice_t")],
  transactionLine: [attr("holdCode_l")],
});

function contextFor(code: string) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  index.upsertFile(`${ENV}/metadata/oraclecpqo/attributes.json`, ATTRS);
  index.upsertFile(SCRIPT, code);
  const ctx = createScriptContext({ path: SCRIPT, index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return ctx;
}

function tokenAt(code: string, word: string, tokens: ReturnType<typeof semanticTokensOf>) {
  return tokens.find((t) => t.start === code.indexOf(word));
}

test("attribute names inside a return string are attribute tokens", () => {
  const code = `sbappend(retVal, "1~netPrice_t~" + a + "|");\nreturn retVal;\n`;
  const token = tokenAt(code, "netPrice_t", semanticTokensOf(contextFor(code)));
  assert.equal(token?.tokenType, "attribute");
  assert.equal(token?.length, "netPrice_t".length);
});

test("keywords get keyword tokens", () => {
  const code = `if (x) { return 1; } else { return 2; }\n`;
  const tokens = semanticTokensOf(contextFor(code));
  assert.equal(tokenAt(code, "if", tokens)?.tokenType, "keyword");
  assert.equal(tokenAt(code, "else", tokens)?.tokenType, "keyword");
  assert.equal(tokenAt(code, "return", tokens)?.tokenType, "keyword");
});

test("local variables get local tokens distinct from attributes and system variables", () => {
  const code = `total = 5;\nreturn total;\n`;
  const tokens = semanticTokensOf(contextFor(code));
  assert.equal(tokenAt(code, "total", tokens)?.tokenType, "local");
  assert.equal(tokens.filter((t) => t.tokenType === "local").length, 2);
});

test("hovering a keyword shows the keyword label and a one-line description", () => {
  const code = `if (x) { return 1; }\n`;
  const hover = hoverAt(contextFor(code), code.indexOf("return") + 1)?.markdown ?? "";
  assert.match(hover, /\(keyword\) return/);
  assert.match(hover, /Exits the current script/);
});

test("hovering a local variable says local variable", () => {
  const code = `total = 5;\nreturn total;\n`;
  const hover = hoverAt(contextFor(code), code.lastIndexOf("total") + 1)?.markdown ?? "";
  assert.match(hover, /\(local variable\) total/);
});

test("hovering an attribute name inside a return string shows the attribute tooltip", () => {
  const code = `sbappend(retVal, "1~netPrice_t~" + a + "|");\nreturn retVal;\n`;
  const hover = hoverAt(contextFor(code), code.indexOf("netPrice_t") + 1)?.markdown ?? "";
  assert.match(hover, /Header attribute/);
});

test("a line attribute read through a loop variable gets an attribute token", () => {
  const code = `for line in transactionLine {\n  x = line.holdCode_l;\n}\n`;
  const token = tokenAt(code, "holdCode_l", semanticTokensOf(contextFor(code)));
  assert.equal(token?.tokenType, "attribute");
  assert.equal(token?.length, "holdCode_l".length);
});
