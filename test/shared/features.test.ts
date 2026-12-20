import { test } from "node:test";
import assert from "node:assert/strict";
import { at, commercePath, metaJson, utilPath } from "../helpers/script.ts";
import { symbolAt, enclosingCall } from "../../src/shared/symbols.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { signatureHelpAt } from "../../src/shared/features/signature-help.ts";
import { definitionAt, referencesAt, prepareRename, renameAt } from "../../src/shared/features/navigation.ts";

const helper = {
  path: utilPath("helper"),
  code: "return p;\n",
  meta: metaJson("helper", { name: "Helper", description: "Formats a value.", returnType: "String", parameters: [{ name: "p", type: "String" }, { name: "q", type: "Integer" }] }),
};
const caller = (code: string) => ({ path: utilPath("caller"), code, meta: metaJson("caller", { parameters: [{ name: "x", type: "String" }], libraryFunctions: ["util.helper"] }) });

test("symbolAt classifies builtin calls, library calls and variables", () => {
  const builtin = at(caller("a = len|(x);\nreturn a;\n"));
  assert.deepEqual(symbolAt(builtin.ctx.program, builtin.offset), { type: "builtin", name: "len", start: 4, end: 7 });
  const lib = at(caller("a = util.hel|per(x);\nreturn a;\n"), [helper]);
  const libSymbol = symbolAt(lib.ctx.program, lib.offset);
  assert.equal(libSymbol?.type, "library");
  assert.equal(libSymbol?.type === "library" && libSymbol.name, "helper");
  const variable = at(caller("a = 1;\nreturn |a;\n"));
  assert.equal(symbolAt(variable.ctx.program, variable.offset)?.type, "variable");
  const none = at(caller("a = 1;|\n"));
  assert.equal(symbolAt(none.ctx.program, none.offset), null);
});

test("enclosingCall finds the call and the active argument", () => {
  const { ctx, offset } = at(caller("a = jsonput(x, \"k\", foo(|1));\n"));
  const call = enclosingCall(ctx.program, ctx.parsed.tokens, offset);
  assert.equal(call?.call.callee.kind === "Identifier" && call.call.callee.name, "foo");
  assert.equal(call?.activeParameter, 0);
  const outer = at(caller("a = jsonput(x, |\"k\", y);\n"));
  assert.equal(enclosingCall(outer.ctx.program, outer.ctx.parsed.tokens, outer.offset)?.activeParameter, 1);
  const outside = at(caller("a = jsonput(x, \"k\", y);|\n"));
  assert.equal(enclosingCall(outside.ctx.program, outside.ctx.parsed.tokens, outside.offset), null);
});

test("completion after util. lists the environment's util scripts with parameter snippets", () => {
  const { ctx, offset } = at(caller("return util.|\n"), [helper]);
  const items = completionsAt(ctx, offset);
  assert.deepEqual(items.map((i) => i.label), ["helper"]);
  assert.equal(items[0].insertText, "helper(${1:p}, ${2:q})");
  assert.match(items[0].documentation ?? "", /Formats a value/);
});

test("completion after commerce. only lists scripts of the same process", () => {
  const mine = { path: commercePath("stepA"), code: "return 1;\n", meta: metaJson("stepA") };
  const theirs = { path: commercePath("stepB", "other"), code: "return 1;\n", meta: metaJson("stepB") };
  const here = { path: commercePath("current"), code: "return commerce.|\n", meta: metaJson("current") };
  const { ctx, offset } = at(here, [mine, theirs]);
  assert.deepEqual(completionsAt(ctx, offset).map((i) => i.label), ["stepA"]);
});

test("general completion offers keywords, built-ins with snippets, variables and library prefixes", () => {
  const { ctx, offset } = at(caller("total = 1;\n|\n"));
  const items = completionsAt(ctx, offset);
  const label = (l: string) => items.find((i) => i.label === l);
  assert.equal(label("if")?.kind, "keyword");
  assert.equal(label("jsonput")?.kind, "function");
  assert.match(label("jsonput")?.insertText ?? "", /^jsonput\(\$\{1:/);
  assert.equal(label("total")?.kind, "variable");
  assert.equal(label("x")?.detail, "parameter String");
  assert.ok(label("util") !== undefined && label("commerce") !== undefined);
});

test("no completions inside strings or comments", () => {
  const inString = at(caller("a = \"hel|lo\";\n"));
  assert.deepEqual(completionsAt(inString.ctx, inString.offset), []);
  const inComment = at(caller("// note |here\na = 1;\n"));
  assert.deepEqual(completionsAt(inComment.ctx, inComment.offset), []);
});

test("hover documents built-in functions", () => {
  const { ctx, offset } = at(caller("a = len|(x);\nreturn a;\n"));
  const hover = hoverAt(ctx, offset);
  assert.match(hover?.markdown ?? "", /len/);
  assert.equal(hover?.start, 4);
});

test("hover documents library calls from the metadata", () => {
  const { ctx, offset } = at(caller("return util.hel|per(x);\n"), [helper]);
  const text = hoverAt(ctx, offset)?.markdown ?? "";
  assert.match(text, /util\.helper\(p: String, q: Integer\): String/);
  assert.match(text, /Formats a value/);
});

test("hover on variables shows parameters and unresolved libraries", () => {
  const param = at(caller("return |x;\n"));
  assert.match(hoverAt(param.ctx, param.offset)?.markdown ?? "", /parameter.*String/s);
  const missing = at(caller("return util.nope|(x);\n"));
  assert.match(hoverAt(missing.ctx, missing.offset)?.markdown ?? "", /not found/i);
  const nothing = at(caller("return 1;|\n"));
  assert.equal(hoverAt(nothing.ctx, nothing.offset), null);
});

test("signature help for built-ins reports the active parameter", () => {
  const { ctx, offset } = at(caller("a = jsonput(x, |);\n"));
  const help = signatureHelpAt(ctx, offset);
  assert.equal(help?.activeParameter, 1);
  assert.match(help?.signatures[0].label ?? "", /jsonput/);
  assert.ok((help?.signatures[0].parameters.length ?? 0) >= 2);
});

test("signature help for library calls uses the metadata parameters", () => {
  const { ctx, offset } = at(caller("return util.helper(x, |);\n"), [helper]);
  const help = signatureHelpAt(ctx, offset);
  assert.deepEqual(help?.signatures[0].parameters, ["p: String", "q: Integer"]);
  assert.equal(help?.activeParameter, 1);
});

test("go to definition on a library call opens the script, on a variable its first assignment", () => {
  const lib = at(caller("return util.hel|per(x);\n"), [helper]);
  assert.deepEqual(definitionAt(lib.ctx, lib.offset), [{ path: helper.path, start: 0, end: 0 }]);
  const variable = at(caller("total = 1;\nreturn to|tal;\n"));
  assert.deepEqual(definitionAt(variable.ctx, variable.offset), [{ path: caller("").path, start: 0, end: 5 }]);
});

test("references of a library call are all call sites in the environment; variables stay local", () => {
  const other = { path: utilPath("other"), code: "return util.helper(1, 2);\n", meta: metaJson("other", { libraryFunctions: ["util.helper"] }) };
  const lib = at(caller("return util.hel|per(x, 1);\n"), [helper, other]);
  const refs = referencesAt(lib.ctx, lib.offset, false);
  assert.deepEqual(refs.map((r) => r.path).sort(), [caller("").path, other.path].sort());
  const withDecl = referencesAt(lib.ctx, lib.offset, true);
  assert.ok(withDecl.some((r) => r.path === helper.path));
  const variable = at(caller("total = 1;\nreturn to|tal + total;\n"));
  assert.equal(referencesAt(variable.ctx, variable.offset, true).length, 3);
});

test("rename works for local variables and parameters, not for built-ins", () => {
  const local = at(caller("tot|al = 1;\nreturn total + len(total);\n"));
  const prepared = prepareRename(local.ctx, local.offset);
  assert.deepEqual(prepared, { start: 0, end: 5, placeholder: "total" });
  const edits = renameAt(local.ctx, local.offset, "sum", null);
  assert.equal(typeof edits === "string" ? -1 : edits.edits.length, 3);

  const param = at(caller("return |x;\n"));
  assert.deepEqual(prepareRename(param.ctx, param.offset), { start: 7, end: 8, placeholder: "x" });
  const builtin = at(caller("a = le|n(x);\nreturn a;\n"));
  assert.equal(prepareRename(builtin.ctx, builtin.offset), null);
});

test("rename rejects invalid or clashing names", () => {
  const { ctx, offset } = at(caller("tot|al = 1;\nother = 2;\nreturn total + other;\n"));
  assert.match(String(renameAt(ctx, offset, "1abc", null)), /valid/i);
  assert.match(String(renameAt(ctx, offset, "other", null)), /already/i);
  assert.match(String(renameAt(ctx, offset, "return", null)), /reserved/i);
  assert.match(String(renameAt(ctx, offset, "x", null)), /already/i, "parameter names clash too");
});
