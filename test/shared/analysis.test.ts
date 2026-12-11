import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import { assignedNames, directCalls, isAssignedBefore, libraryCalls, readIdentifiers } from "../../src/shared/analysis.ts";

const prog = (src: string) => parse(src).program;

test("libraryCalls finds util./commerce. calls with their name spans", () => {
  const src = "a = util.foo(1); b = commerce.bar(); c = other.baz(2);";
  const calls = libraryCalls(prog(src));
  assert.deepEqual(calls.map((c) => [c.kind, c.name]), [["util", "foo"], ["commerce", "bar"]]);
  assert.equal(src.slice(calls[0].nameStart, calls[0].nameEnd), "foo");
  assert.equal(calls[0].argCount, 1);
  assert.equal(calls[1].argCount, 0);
});

test("libraryCalls is case-insensitive for util/commerce but keeps the script name's case", () => {
  const calls = libraryCalls(prog("a = UTIL.MyFunc(1);"));
  assert.deepEqual(calls.map((c) => [c.kind, c.name]), [["util", "MyFunc"]]);
});

test("directCalls lists built-in style calls with argument counts", () => {
  const calls = directCalls(prog("put(d, \"k\", get(e, \"k\")); x = len(s);"));
  assert.deepEqual(calls.map((c) => [c.name, c.argCount]), [["put", 3], ["get", 2], ["len", 1]]);
});

test("assignedNames includes assignment targets and loop variables, not indexed targets", () => {
  const names = assignedNames(prog("a = 1; for r in rows { b = r; } c[0] = 2; d.e = 3;"));
  assert.deepEqual([...names].sort(), ["a", "b", "r"]);
});

test("isAssignedBefore requires an assignment above the read in an enclosing scope", () => {
  const src = "a = 1; if (a) { b = 2; c = b; } d = b;";
  const program = prog(src);
  assert.equal(isAssignedBefore(program, "a", src.indexOf("if")), true);
  assert.equal(isAssignedBefore(program, "b", src.indexOf("c = b") + 4), true);
  assert.equal(isAssignedBefore(program, "b", src.indexOf("d = b") + 4), false);
  assert.equal(isAssignedBefore(program, "x", src.indexOf("a =")), false);
});

test("readIdentifiers excludes assignment targets, callees, members' properties and library prefixes", () => {
  const ids = readIdentifiers(prog("a = b + c; d = util.foo(e); f = line.price; g = string[n]; h(i); j[k] = 1;"));
  assert.deepEqual(ids.map((i) => i.name).sort(), ["b", "c", "e", "i", "j", "k", "line", "n"]);
});

test("readIdentifiers includes names used inside conditions, loops and print", () => {
  const ids = readIdentifiers(prog("if (x and not y) { print z; } for i in xs { return i; }"));
  assert.deepEqual(ids.map((i) => i.name).sort(), ["i", "x", "xs", "y", "z"]);
});
