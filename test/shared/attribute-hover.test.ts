import { test } from "node:test";
import assert from "node:assert/strict";
import { hoverAt } from "../../src/shared/features/hover.ts";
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
  transaction: [attr("netPrice_t", "Net Price"), attr("discount", "Header Discount")],
  transactionLine: [attr("discount", "Line Discount")],
});
const meta = (mainDocAttributes: string[]) =>
  JSON.stringify({ name: "calc", variableName: "calc", description: "", returnType: "String", parameters: [], libraryFunctions: [], mainDocAttributes, subDocAttributes: [], systemAttributes: [] });

function hover(code: string, word: string, declared: string[] = []): string {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV, OTHER_ENV]);
  for (const root of [ENV, OTHER_ENV]) index.upsertFile(`${root}/metadata/oraclecpqo/attributes.json`, ATTRS);
  index.upsertFile(lib(ENV, "calc"), code);
  index.upsertFile(lib(ENV, "calc").replace(/\.bml$/, "-meta.json"), meta(declared));
  index.upsertFile(lib(ENV, "totals"), "netPrice_t = 5;\nreturn \"\";\n");
  index.upsertFile(lib(ENV, "unrelated"), "return \"\";\n");
  index.upsertFile(lib(OTHER_ENV, "elsewhere"), "x = netPrice_t;\nreturn x;\n");
  const ctx = createScriptContext({ path: lib(ENV, "calc"), index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return hoverAt(ctx, code.indexOf(word) + 1)?.markdown ?? "";
}

test("the attribute hover leads with a header or line badge and the process", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t", ["netPrice_t"]);
  assert.match(md.split("\n\n")[1] ?? "", /^\*\*Header attribute\*\* · process `oraclecpqo`/);
});

test("the attribute hover counts and links the scripts in this environment that use it", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t", ["netPrice_t"]);
  assert.match(md, /Used by 2 scripts: \[calc\]\(file:\/\/.*\), \[totals\]/);
  assert.doesNotMatch(md, /elsewhere|unrelated/);
});

test("the attribute hover notes when the name is both a header and a line attribute", () => {
  const md = hover("x = discount;\nreturn x;\n", "discount", ["discount"]);
  assert.match(md, /Also a line attribute/);
});

test("an undeclared attribute links to the command that adds it to -meta.json", () => {
  const md = hover("x = netPrice_t;\nreturn x;\n", "netPrice_t");
  const args = encodeURIComponent(JSON.stringify([lib(ENV, "calc"), "netPrice_t", "mainDocAttributes"]));
  assert.ok(md.includes(`[Add to mainDocAttributes](command:argano.bml.addAttributeToMeta?${args})`), md);
});
