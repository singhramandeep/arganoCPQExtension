import { test } from "node:test";
import assert from "node:assert/strict";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { definitionAt, prepareRename, referencesAt } from "../../src/shared/features/navigation.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const OTHER_ENV = "/ws/Acme/TEST";
const lib = (root: string, name: string) => `${root}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/${name}/${name}.bml`;
const attr = (variableName: string, label: string) => ({ variableName, label, description: "", userDefault: null, type: "Currency", usageType: "Standard", dateModified: null });
const ATTRS = JSON.stringify({
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("netPrice_t", "Net Price"), attr("discount", "Header Discount"), attr("_transaction_customer_id", "Customer ID")],
  transactionLine: [attr("discount", "Line Discount"), attr("holdCode_l", "Hold Code")],
});
const meta = (mainDocAttributes: string[], subDocAttributes: string[] = []) =>
  JSON.stringify({ name: "calc", variableName: "calc", description: "", returnType: "String", parameters: [], libraryFunctions: [], mainDocAttributes, subDocAttributes, systemAttributes: [] });

interface HoverOptions {
  declared?: string[];
  subDeclared?: string[];
  withAttrs?: boolean;
}

function contextFor(code: string, options: HoverOptions = {}) {
  const { declared = [], subDeclared = [], withAttrs = true } = options;
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV, OTHER_ENV]);
  if (withAttrs) for (const root of [ENV, OTHER_ENV]) index.upsertFile(`${root}/metadata/oraclecpqo/attributes.json`, ATTRS);
  index.upsertFile(lib(ENV, "calc"), code);
  index.upsertFile(lib(ENV, "calc").replace(/\.bml$/, "-meta.json"), meta(declared, subDeclared));
  index.upsertFile(lib(ENV, "totals"), "netPrice_t = 5;\nfor line in transactionLine { h = line.holdCode_l; }\nreturn \"\";\n");
  index.upsertFile(lib(ENV, "unrelated"), "return \"\";\n");
  index.upsertFile(lib(OTHER_ENV, "elsewhere"), "x = netPrice_t;\nreturn x;\n");
  const ctx = createScriptContext({ path: lib(ENV, "calc"), index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return ctx;
}

function hover(code: string, word: string, options: HoverOptions = {}): string {
  const ctx = contextFor(code, options);
  return hoverAt(ctx, code.indexOf(word) + 1)?.markdown ?? "";
}

test("the attribute hover leads with a header or line badge and the process", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t", { declared: ["netPrice_t"] });
  assert.match(md.split("\n\n")[1] ?? "", /^\*\*Header attribute\*\* · process `oraclecpqo`/);
});

test("the attribute hover counts and links the scripts in this environment that use it", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t", { declared: ["netPrice_t"] });
  assert.match(md, /Used by 2 scripts: \[calc\]\(file:\/\/.*\), \[totals\]/);
  assert.doesNotMatch(md, /elsewhere|unrelated/);
});

test("the attribute hover notes when the name is both a header and a line attribute", () => {
  const md = hover("x = discount;\nreturn x;\n", "discount", { declared: ["discount"] });
  assert.match(md, /Also a line attribute/);
});

test("an undeclared attribute links to the command that adds it to -meta.json", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t");
  const args = encodeURIComponent(JSON.stringify([lib(ENV, "calc"), "netPrice_t", "mainDocAttributes"]));
  assert.ok(md.includes(`[Add to mainDocAttributes](command:argano.bml.addAttributeToMeta?${args})`), md);
});

test("hovering on a line attribute (<var>.<attr>) shows the Line attribute tooltip, usage links, and disambiguates shared names", () => {
  const lineMd = hover("for line in transactionLine { x = line.holdCode_l; }\nreturn \"\";\n", "holdCode_l", { subDeclared: ["holdCode_l"] });
  assert.match(lineMd, /\(line attribute\) holdCode_l: Currency/);
  assert.match(lineMd, /\*\*Line attribute\*\* · process `oraclecpqo`/);
  assert.match(lineMd, /Declared in `subDocAttributes`/);
  assert.match(lineMd, /Used by 2 scripts: \[calc\]\(file:\/\/.*\), \[totals\]/);

  const sharedMd = hover("for row in transactionLine { x = row.discount; }\nreturn \"\";\n", "discount", { subDeclared: ["discount"] });
  assert.match(sharedMd, /\*\*Line attribute\*\* · process `oraclecpqo`/);
  assert.match(sharedMd, /Line Discount/);
  assert.match(sharedMd, /Also a header attribute/);

  const headerOnlyOnLine = hover("for line in transactionLine { x = line.netPrice_t; }\nreturn \"\";\n", "netPrice_t");
  assert.equal(headerOnlyOnLine, "");

  const headerUnderscoreOnLine = hover("for line in transactionLine { x = line._transaction_customer_id; }\nreturn \"\";\n", "_transaction_customer_id");
  assert.equal(headerUnderscoreOnLine, "");
});

test("without attributes.json, <var>._* shows a line attribute fallback and unknown properties show no hover", () => {
  const underscoreMd = hover("for line in transactionLine { x = line._document_number; }\nreturn \"\";\n", "_document_number", { withAttrs: false });
  assert.match(underscoreMd, /\(line attribute\) _document_number/);
  const unknownMd = hover("for line in transactionLine { x = line.unknownProp; }\nreturn \"\";\n", "unknownProp", { withAttrs: false });
  assert.equal(unknownMd, "");
});

test("navigation and rename do not treat a <var>.<attr> line attribute as a local variable", () => {
  const code = "discount = 1;\nfor line in transactionLine { x = line.discount; }\nreturn \"\";\n";
  const ctx = contextFor(code, { subDeclared: ["discount"] });
  const offset = code.indexOf("line.discount") + "line.".length + 1;
  assert.deepEqual(definitionAt(ctx, offset), []);
  assert.deepEqual(referencesAt(ctx, offset, true), []);
  assert.equal(prepareRename(ctx, offset), null);
});
