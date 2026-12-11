import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import {
  convertAllStringConcats,
  convertStringConcatAt,
  findStringConcatSites,
} from "../../src/shared/code-transforms.ts";

test("findStringConcatSites finds oneshot assign with string literal and identifier", () => {
  const source = 'msg = "Hi " + customerName + "!";\nreturn msg;';
  const sites = findStringConcatSites(parse(source).program);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].kind, "oneshot");
  assert.equal(sites[0].target, "msg");
});

test("findStringConcatSites finds accumulator and return; skips numeric and builder calls", () => {
  const source = [
    "n = 0;",
    "n = n + 1;",
    'out = "";',
    'out = out + "a";',
    'return "x" + name;',
    "sb = stringbuilder();",
    'sbappend(sb, "z");',
    "text = sbtostring(sb);",
  ].join("\n");
  const sites = findStringConcatSites(parse(source).program);
  const kinds = sites.map((s) => s.kind).sort();
  assert.deepEqual(kinds, ["accumulator", "return"]);
});

test("findStringConcatSites ignores stringy + inside if conditions", () => {
  const source = 'if ("a" + name == "b") {\n  x = 1;\n}\n';
  assert.equal(findStringConcatSites(parse(source).program).length, 0);
});

test("convertStringConcatAt rewrites oneshot with string() on numeric pieces", () => {
  const source = ['total = 0;', 'msg = "Total: " + total + ".";', ""].join("\n");
  const offset = source.indexOf("msg");
  const out = convertStringConcatAt(source, offset);
  assert.ok(out !== null);
  assert.match(out!, /msg_sb\s*=\s*stringbuilder\(\);/);
  assert.match(out!, /sbappend\(msg_sb,\s*"Total: ",\s*string\(total\),\s*"\."\)/);
  assert.match(out!, /msg\s*=\s*sbtostring\(msg_sb\);/);
  assert.equal(parse(out!).diagnostics.length, 0);
});

test("convertStringConcatAt rewrites return concat", () => {
  const source = 'return "Hi " + customerName;\n';
  const out = convertStringConcatAt(source, 0);
  assert.ok(out !== null);
  assert.match(out!, /result_sb\s*=\s*stringbuilder\(\);/);
  assert.match(out!, /return sbtostring\(result_sb\);/);
  assert.equal(parse(out!).diagnostics.length, 0);
});

test("convertStringConcatAt uses msg_sb2 when msg_sb is taken", () => {
  const source = ['msg_sb = 1;', 'msg = "a" + name;', ""].join("\n");
  const out = convertStringConcatAt(source, source.indexOf("msg ="));
  assert.ok(out !== null);
  assert.match(out!, /msg_sb2\s*=\s*stringbuilder\(\);/);
});

test("convertStringConcatAt returns null for numeric addition", () => {
  const source = "n = n + 1;\n";
  assert.equal(convertStringConcatAt(source, 0), null);
});

test("convertStringConcatAt finds the statement from cursor on the same line", () => {
  const source = 'msg = "Hi " + customerName;\n';
  const out = convertStringConcatAt(source, 0);
  assert.ok(out !== null);
  assert.match(out!, /msg_sb\s*=\s*stringbuilder\(\);/);
});

test("convertAllStringConcats converts every site and reports count", () => {
  const source = [
    'a = "x" + name;',
    'b = b + "!";',
    'return "y" + name;',
  ].join("\n");
  const { text, count } = convertAllStringConcats(source);
  assert.equal(count, 3);
  assert.match(text, /a_sb\s*=\s*stringbuilder/);
  assert.match(text, /sbappend/);
  assert.match(text, /return sbtostring/);
  assert.equal(parse(text).diagnostics.length, 0);
});

test("convertAllStringConcats skips already-converted builder usage", () => {
  const source = ['sb = stringbuilder();', 'sbappend(sb, "a");', "t = sbtostring(sb);"].join("\n");
  const { text, count } = convertAllStringConcats(source);
  assert.equal(count, 0);
  assert.equal(text, source);
});
