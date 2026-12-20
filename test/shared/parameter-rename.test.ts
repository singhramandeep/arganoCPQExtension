import { test } from "node:test";
import assert from "node:assert/strict";
import { at, metaJson, utilPath } from "../helpers/script.ts";
import { highlightsAt, prepareRename, renameAt } from "../../src/shared/features/navigation.ts";
import type { RenameResult, TextEdit } from "../../src/shared/features/navigation.ts";

/** Applies non-overlapping edits from the end of the text so earlier offsets stay valid. */
function apply(text: string, edits: TextEdit[]): string {
  return [...edits].sort((a, b) => b.start - a.start).reduce((t, e) => t.slice(0, e.start) + e.newText + t.slice(e.end), text);
}

const PATH = utilPath("calc");
const META = metaJson("calc", { name: "x", parameters: [{ name: "x", type: "String" }, { name: "y", type: "Integer" }] });

const caller = (code: string) => ({ path: utilPath("caller"), code, meta: metaJson("caller", { parameters: [{ name: "x", type: "String" }] }) });

test("a parameter is renamed in the script and in its meta declaration, and nothing else in the meta", () => {
  const { ctx, offset } = at({ path: PATH, code: "return |x + y;\n", meta: META });
  assert.deepEqual(prepareRename(ctx, offset), { start: 7, end: 8, placeholder: "x" });
  const result = renameAt(ctx, offset, "amount", META) as RenameResult;
  assert.equal(apply(ctx.source, result.edits), "return amount + y;\n");
  const renamed = JSON.parse(apply(META, result.metaEdits)) as { name: string; parameters: { name: string }[] };
  assert.deepEqual(renamed.parameters.map((p) => p.name), ["amount", "y"]);
  assert.equal(renamed.name, "x", "a top-level field with the same value is not a parameter");
});

test("a parameter declared in the header is renamed on its PARAM line", () => {
  const code = "// NAME: Calc\n// VARNAME: calc\n// PARAM: x (String)\n// PARAM: xy (Integer)\nreturn |x;\n";
  const { ctx, offset } = at({ path: PATH, code });
  const result = renameAt(ctx, offset, "amount", null) as RenameResult;
  assert.equal(apply(ctx.source, result.edits), "// NAME: Calc\n// VARNAME: calc\n// PARAM: amount (String)\n// PARAM: xy (Integer)\nreturn amount;\n");
  assert.deepEqual(result.metaEdits, []);
});

test("a parameter is not renamed when the meta file exists but could not be read", () => {
  const { ctx, offset } = at({ path: PATH, code: "return |x;\n", meta: META });
  assert.match(String(renameAt(ctx, offset, "amount", null)), /meta/i);
});

test("a parameter cannot take the name of another variable in the script", () => {
  const { ctx, offset } = at({ path: PATH, code: "return |x + y;\n", meta: META });
  assert.match(String(renameAt(ctx, offset, "y", META)), /already/i);
});

test("names that are neither parameters nor assigned locals are still not renamable", () => {
  const { ctx, offset } = at(caller("return |Total;\n"));
  assert.equal(prepareRename(ctx, offset), null);
});

test("highlights mark every use of the local variable or parameter under the cursor", () => {
  const local = at(caller("total = 1;\nreturn to|tal + total;\n"));
  assert.equal(highlightsAt(local.ctx, local.offset).length, 3);
  const param = at({ path: PATH, code: "return |x + x;\n", meta: META });
  assert.equal(highlightsAt(param.ctx, param.offset).length, 2);
  const builtin = at(caller("a = le|n(x);\n"));
  assert.deepEqual(highlightsAt(builtin.ctx, builtin.offset), []);
  const attribute = at(caller("return |Total;\n"));
  assert.deepEqual(highlightsAt(attribute.ctx, attribute.offset), [], "commerce attributes are not highlighted as variables");
});