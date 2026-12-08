import { test } from "node:test";
import assert from "node:assert/strict";
import { at, metaJson, utilPath } from "../helpers/script.ts";
import { inlayHintsIn } from "../../src/shared/features/inlay-hints.ts";

const helper = {
  path: utilPath("helper"),
  code: "return p;\n",
  meta: metaJson("helper", { name: "Helper", parameters: [{ name: "p", type: "String" }, { name: "q", type: "Integer" }] }),
};
const caller = (code: string, parameters: { name: string; type: string }[] = [{ name: "x", type: "String" }]) => ({
  path: utilPath("caller"),
  code,
  meta: metaJson("caller", { parameters, libraryFunctions: ["util.helper"] }),
});

function hintsFor(code: string, parameters?: { name: string; type: string }[]) {
  const { ctx } = at(caller(code, parameters), [helper]);
  return inlayHintsIn(ctx, 0, code.length);
}

test("a library call shows the parameter name before each argument", () => {
  const code = 'a = util.helper("abc", 2);\nreturn a;\n';
  assert.deepEqual(hintsFor(code), [
    { offset: code.indexOf('"abc"'), label: "p:" },
    { offset: code.indexOf("2)"), label: "q:" },
  ]);
});

test("no hint when the argument is a variable with the same name as the parameter", () => {
  const code = "a = util.helper(p, 2);\nreturn a;\n";
  assert.deepEqual(hintsFor(code, [{ name: "p", type: "String" }]).map((h) => h.label), ["q:"]);
});

test("arguments beyond the declared parameters get no hint", () => {
  const code = 'a = util.helper("a", 1, "extra");\nreturn a;\n';
  assert.deepEqual(hintsFor(code).map((h) => h.label), ["p:", "q:"]);
});

test("a library script that is not in the workspace gets no hints", () => {
  const { ctx } = at(caller('a = util.missing("a");\nreturn a;\n'));
  assert.deepEqual(inlayHintsIn(ctx, 0, 100), []);
});

test("a built-in with exactly one signature shows its parameter names, without brackets", () => {
  const code = 'a = replace("abc", "a", "b");\nreturn a;\n';
  const { ctx } = at(caller(code));
  assert.deepEqual(inlayHintsIn(ctx, 0, code.length).map((h) => h.label), ["str:", "old:", "new:"]);
});

test("optional built-in parameters are named without their brackets", () => {
  const code = 'a = replace("abc", "a", "b", 1);\nreturn a;\n';
  const { ctx } = at(caller(code));
  assert.equal(inlayHintsIn(ctx, 0, code.length).at(-1)?.label, "n:");
});

test("hints are only returned for the requested range", () => {
  const code = 'a = util.helper("abc", 2);\nb = util.helper("def", 3);\nreturn a;\n';
  const { ctx } = at(caller(code), [helper]);
  const secondLine = code.indexOf("\n") + 1;
  const hints = inlayHintsIn(ctx, secondLine, code.length);
  assert.deepEqual(hints.map((h) => h.offset), [code.indexOf('"def"'), code.indexOf("3)")]);
});

test("hints are sorted by position", () => {
  const code = 'a = util.helper(util.helper("x", 1), 2);\nreturn a;\n';
  const offsets = hintsFor(code).map((h) => h.offset);
  assert.deepEqual(offsets, [...offsets].sort((x, y) => x - y));
});
