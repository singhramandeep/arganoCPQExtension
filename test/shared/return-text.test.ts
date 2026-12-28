// The return statement as the name of a row. All code here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { returnTextOf } from "../../src/shared/return-text.ts";

const labelOf = (source: string): string | undefined => returnTextOf(source)?.label;

test("the last return outside every if and loop is the name", () => {
  assert.equal(labelOf('if (a == "") {\n  return "";\n}\nreturn boardNumberArray;\n'), "return boardNumberArray");
  assert.equal(labelOf('return early;\nif (a) { return inside; }'), "return early");
  assert.equal(labelOf('if (a) { return first; } else { return second; }'), "return second");
});

test("a return is on one line, without its comments, and cut when it is long", () => {
  assert.equal(labelOf('return a + // why\n    "b" /* and */ + c ;'), 'return a + "b" + c');
  const long = returnTextOf(`return "${"x".repeat(100)}";`);
  assert.equal(long?.label.length, 60);
  assert.match(long?.label ?? "", /^return "x+…$/);
  assert.equal(long?.full, `return "${"x".repeat(100)}"`);
});

test("the cut never splits a character", () => {
  const label = labelOf(`return "${"x".repeat(50)}${"\u{1F600}".repeat(20)}";`) ?? "";
  assert.equal([...label].length, 60);
  assert.ok(encodeURIComponent(label) !== ""); // throws on half a character
});

test("a script without a return that gives a value has no such name", () => {
  assert.equal(returnTextOf(""), null);
  assert.equal(returnTextOf("a = 1;"), null);
  assert.equal(returnTextOf("// return x;\nprint \"return y\";"), null);
});
