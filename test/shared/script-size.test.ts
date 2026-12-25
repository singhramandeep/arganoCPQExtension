// How a Script's lines split into code, comment and blank, and the texts the Explorer shows for them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addSizes, countLines, sizeText, sizeTooltip } from "../../src/shared/script-size.ts";

/** code, comment, blank, blocks */
const CASES: [what: string, source: string, expected: [number, number, number, number]][] = [
  ["an empty script", "", [0, 0, 0, 0]],
  ["one line of each kind", "x = 1;\n// why\n\n", [1, 1, 1, 0]],
  ["code before a comment is code", "x = 1; // why\n", [1, 0, 0, 0]],
  ["code after a comment is code", "/* why */ x = 1;\n", [1, 0, 0, 1]],
  ["code behind the end of a block is code", "/* a\nb */ x = 1;\n", [1, 1, 0, 1]],
  ["every line of a block is a comment line, also an empty one", "/*\n\n a\n*/\n", [0, 4, 0, 1]],
  ["commented-out code is comment", "/* x = 1;\ny = 2; */\nz = 3;\n", [1, 2, 0, 1]],
  ["several // lines are not a block", "// a\n// b\n// c\n", [0, 3, 0, 0]],
  ["two blocks count twice", "/* a */\n/* b */\n", [0, 2, 0, 2]],
  ["two blocks on one line are one comment line", "/* a */ /* b */\n", [0, 1, 0, 2]],
  ["a marker inside a string is not a comment", 'url = "https://example.com"; \nx = "/*";\ny = "*/";\n', [3, 0, 0, 0]],
  ["a block that starts inside a line comment is not a block", "// /* a\nx = 1;\n", [1, 1, 0, 0]],
  ["a string over several lines is code, its empty line too", 'x = "a\n\nb";\n', [3, 0, 0, 0]],
  ["a character that is not BML is code", "#\n", [1, 0, 0, 0]],
  ["spaces and tabs are blank", " \t\nx = 1;\n", [1, 0, 1, 0]],
  ["an unfinished block runs to the end", "x = 1;\n/* a\nb\n", [1, 2, 0, 1]],
];

describe("countLines", () => {
  for (const [what, source, [code, comment, blank, blocks]] of CASES) {
    it(what, () => {
      const expected = { total: code + comment + blank, code, comment, blank, blocks };
      assert.deepEqual(countLines(source), expected);
      assert.deepEqual(countLines(source.replace(/\n/g, "\r\n")), expected, "Windows line ends");
    });
  }

  it("gives the same result without the last line end", () => {
    assert.deepEqual(countLines("x = 1;\n// a"), countLines("x = 1;\n// a\n"));
    assert.deepEqual(countLines("/* a\n*/"), countLines("/* a\n*/\r\n"));
  });
});

describe("texts", () => {
  const size = { total: 12480, code: 9000, comment: 2480, blank: 1000, blocks: 210 };

  it("a row has the scripts, the lines and what is not deployed, without the last part when it is zero", () => {
    assert.equal(sizeText({ scripts: 42, undeployed: 3, size }), "42 scripts · 12,480 lines · 3 not deployed");
    assert.equal(sizeText({ scripts: 42, undeployed: 0, size }), "42 scripts · 12,480 lines");
    assert.equal(sizeText({ scripts: 1, undeployed: 1, size: countLines("x = 1;") }), "1 script · 1 line · 1 not deployed");
  });

  it("the tooltip has the split and the number of comment blocks", () => {
    assert.equal(sizeTooltip(size), "12,480 lines: 9,000 code, 2,480 comment, 1,000 blank\n210 comment blocks");
    assert.equal(sizeTooltip(countLines("/* a */")), "1 line: 0 code, 1 comment, 0 blank\n1 comment block");
  });

  it("sizes add up", () => {
    assert.deepEqual(addSizes([countLines("x = 1;\n"), countLines("/* a */\n\n")]), { total: 3, code: 1, comment: 1, blank: 1, blocks: 1 });
  });
});
