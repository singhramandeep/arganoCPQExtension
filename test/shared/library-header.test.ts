import { test } from "node:test";
import assert from "node:assert/strict";
import { addLogLine, hasLibraryHeader, headerDateTime, libraryHeader, setHeaderDescription, withLibraryHeader } from "../../src/shared/library-header.ts";
import { parse } from "../../src/shared/parser.ts";

const now = new Date(2026, 11, 26, 9, 5);
const input = { name: "Calc Total", varName: "calcTotal", author: "Jane Doe", description: "Adds up the lines.", now };
const header = libraryHeader(input);

test("a new script starts with the agreed header", () => {
  const lines = header.split("\n");
  assert.match(lines[0], /^\/\*{100,}$/);
  assert.equal(lines[1], "Library:     Calc Total (calcTotal)");
  assert.equal(lines[2], "Author:      Jane Doe");
  assert.match(lines[3], /^Date:        26\/12\/2026 09:05 \S+$/);
  assert.equal(lines[4], "Description: Adds up the lines.");
  assert.equal(lines[5], "Log:         26/12/2026    Jane Doe    Initial creation");
  assert.match(lines[6], /^ \*{100,}\/$/);
});

test("the time is the computer's own, with the name of its zone", () => {
  const at = new Date("2026-12-26T03:35:00Z");
  assert.equal(headerDateTime(at, "Asia/Kolkata"), "26/12/2026 09:05 IST");
  assert.equal(headerDateTime(at, "America/New_York"), "25/12/2026 22:35 EST");
  assert.equal(headerDateTime(at, "UTC"), "26/12/2026 03:35 UTC");
});

test("no text can end the comment or add lines to it", () => {
  const code = libraryHeader({ ...input, name: "a */ x = 1; /*", description: "one\n */ y = 2;\r\nLog: fake **/" }) + "return 1;\n";
  assert.equal(code.split("\n").length, 10);
  const { program, diagnostics } = parse(code);
  assert.deepEqual(diagnostics, []);
  assert.equal(program.body.length, 1);
});

test("a log line goes below the last one", () => {
  const code = `${header}return 1;\n`;
  const once = addLogLine(code, { author: "Raj", change: "Reads the price\nfrom a table", now });
  const twice = addLogLine(once, { author: "", change: "Fixes */ a typo", now });
  const lines = twice.split("\n");
  assert.equal(lines[6], "             26/12/2026    Raj    Reads the price from a table");
  assert.equal(lines[7], "             26/12/2026    Fixes * / a typo");
  assert.match(lines[8], /^ \*{100,}\/$/);
  assert.ok(twice.endsWith("return 1;\n"));
  assert.deepEqual(parse(twice).diagnostics, []);
});

test("a log line keeps Windows line ends and also works below Oracle's own header", () => {
  const code = `// NAME: x\n/* Prompt History: */\n${header}return 1;\n`.replace(/\n/g, "\r\n");
  const changed = addLogLine(code, { author: "Raj", change: "Fix", now });
  assert.match(changed, /Initial creation\r\n {13}26\/12\/2026 {4}Raj {4}Fix\r\n \*+\/\r\n/);
  assert.doesNotMatch(changed, /[^\r]\n/);
});

test("only a library header above the code counts", () => {
  for (const code of ["return 1;\n", "/* Author: x */\nreturn 1;\n", `x = 1;\n${header}`]) {
    assert.equal(hasLibraryHeader(code), false);
    assert.equal(addLogLine(code, { author: "Raj", change: "Fix", now }), code);
    assert.equal(setHeaderDescription(code, "New"), code);
  }
});

test("a new description replaces the old one, also over several lines, and keeps the log", () => {
  const long = header.replace("Adds up the lines.", "Adds up\n             the lines.");
  const changed = setHeaderDescription(long, "Sums $& and $1.");
  assert.match(changed, /\nDescription: Sums \$& and \$1\.\nLog: {9}26\/12\/2026/);
  assert.doesNotMatch(changed, /the lines/);
});

test("a script that starts with a comment keeps it instead of getting a header", () => {
  assert.equal(withLibraryHeader("return 1;\n", input), `${header}return 1;\n`);
  for (const code of ["// NAME: x\nreturn 1;\n", "\n/* mine */\nreturn 1;\n"]) assert.equal(withLibraryHeader(code, input), code);
});
