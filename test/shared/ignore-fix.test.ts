import { test } from "node:test";
import assert from "node:assert/strict";
import { ignoreEditFor, isIgnorableCode } from "../../src/shared/ignore-fix.ts";
import { lex } from "../../src/shared/lexer.ts";

/** Applies the edit (if any) to the source and returns the new source. */
function applied(source: string, line: number, code: string): string | null {
  const edit = ignoreEditFor(source, lex(source).comments, line, code);
  if (edit === null) return null;
  return source.slice(0, edit.start) + edit.newText + source.slice(edit.end);
}

test("a line with no comment gets //bml-ignore <code> at its end", () => {
  assert.equal(applied("x = 1;\ny = 2;\n", 0, "unused-variable"), "x = 1; //bml-ignore unused-variable\ny = 2;\n");
});

test("trailing spaces are dropped before the ignore comment is added", () => {
  assert.equal(applied("x = 1;   \n", 0, "unused-variable"), "x = 1; //bml-ignore unused-variable\n");
});

test("an existing //bml-ignore on the line gets the code added after a comma", () => {
  assert.equal(applied("x = 1; //bml-ignore unused-variable\n", 0, "print-statement"), "x = 1; //bml-ignore unused-variable, print-statement\n");
});

test("a line that already ignores the code is left alone", () => {
  assert.equal(applied("x = 1; //bml-ignore unused-variable\n", 0, "unused-variable"), null);
});

test("a line with another comment is left alone, since two comments cannot share the line", () => {
  assert.equal(applied("x = 1; // note\n", 0, "unused-variable"), null);
});

test("trailing spaces after an existing //bml-ignore stay at the end of the line", () => {
  assert.equal(applied("x = 1; //bml-ignore unused-variable   \n", 0, "print-statement"), "x = 1; //bml-ignore unused-variable, print-statement   \n");
});

test("a //bml-ignore with no codes gets the code without a leading comma", () => {
  assert.equal(applied("x = 1; //bml-ignore   \n", 0, "unused-variable"), "x = 1; //bml-ignore unused-variable   \n");
});

test("a block comment that is closed on the line does not stop the ignore", () => {
  assert.equal(applied("x = 1; /* note */\n", 0, "unused-variable"), "x = 1; /* note */ //bml-ignore unused-variable\n");
});

test("a line whose block comment runs past it is left alone, since the ignore would sit inside the comment", () => {
  assert.equal(applied("x = 1; /* open\nstill open */\n", 0, "unused-variable"), null);
});

test("a line that closes a block comment can take the ignore after the comment", () => {
  assert.equal(applied("x = 1; /* open\nstill open */\n", 1, "unused-variable"), "x = 1; /* open\nstill open */ //bml-ignore unused-variable\n");
});

test("a // inside a string is not a comment", () => {
  assert.equal(applied('url = "http://example.com";\n', 0, "unused-variable"), 'url = "http://example.com"; //bml-ignore unused-variable\n');
});

test("the line is found by number, and a CRLF line ending stays after the edit", () => {
  assert.equal(applied("a = 1;\r\nb = 2;\r\n", 1, "unused-variable"), "a = 1;\r\nb = 2; //bml-ignore unused-variable\r\n");
});

test("only rule codes can be ignored, not the verify tag or the ignore-rule warning itself", () => {
  assert.equal(isIgnorableCode("unused-variable"), true);
  assert.equal(isIgnorableCode("verify-variable"), false);
  assert.equal(isIgnorableCode("unknown-ignore-rule"), false);
  assert.equal(isIgnorableCode("not-a-rule"), false);
});
