import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import { sexpr } from "../helpers/sexpr.ts";

function ast(source: string): string {
  const result = parse(source);
  assert.deepEqual(result.diagnostics, [], `unexpected diagnostics for: ${source}`);
  return sexpr(result.program);
}

test("arithmetic precedence", () => {
  assert.equal(ast("a = 1 + 2 * 3;"), "(= a (+ 1 (* 2 3)))");
  assert.equal(ast("a = (1 + 2) * 3 % 4;"), "(= a (% (* (+ 1 2) 3) 4))");
  assert.equal(ast("a = -b + c;"), "(= a (+ (- b) c))");
});

test("logical and comparison operators", () => {
  assert.equal(ast("x = a and b or c;"), "(= x (or (and a b) c))");
  assert.equal(ast("x = not(a) and b;"), "(= x (and (not a) b))");
  assert.equal(ast("x = a <> b;"), "(= x (<> a b))");
  assert.equal(ast("x = a == 1 and b >= 2 or c <= 3;"), "(= x (or (and (== a 1) (>= b 2)) (<= c 3)))");
  assert.equal(ast("x = not a == b;"), "(= x (not (== a b)))");
});

test("literals", () => {
  assert.equal(ast('x = "a\\"b"; y = 1.5; z = true; w = false; n = null;'), '(= x "a\\"b") (= y 1.5) (= z true) (= w false) (= n null)');
});

test("numbers may start with a dot", () => {
  assert.equal(ast("x = v * .01;"), "(= x (* v .01))");
});

test("calls, member access and library calls", () => {
  assert.equal(ast("y = util.foo(a, 1);"), "(= y (call (. util foo) a 1))");
  assert.equal(ast("y = commerce.bar();"), "(= y (call (. commerce bar)))");
  assert.equal(ast("s = line._document_number;"), "(= s (. line _document_number))");
  assert.equal(ast("put(d, \"k\", get(e, \"k\"));"), '(call put d "k" (call get e "k"))');
});

test("indexing and indexed assignment", () => {
  assert.equal(ast("a[i] = 2;"), "(= (idx a i) 2)");
  assert.equal(ast("m = a[1][2];"), "(= m (idx (idx a 1) 2))");
  assert.equal(ast("v = listOfSteps[currStepPos + 1];"), "(= v (idx listOfSteps (+ currStepPos 1)))");
});

test("typed arrays: literal, sized allocation and nested literals", () => {
  assert.equal(ast('arr = String[]{"a", "b"};'), '(= arr (array String "a" "b"))');
  assert.equal(ast("arr = string[5];"), "(= arr (alloc string 5))");
  assert.equal(ast("arr = string[n][m];"), "(= arr (alloc string n m))");
  assert.equal(ast("list = integer[];"), "(= list (alloc integer))");
  assert.equal(ast('t = String[][]{{"a"},{"b"}};'), '(= t (array String (array - "a") (array - "b")))');
  assert.equal(ast("x = String(5);"), "(= x (call String 5))");
});

test("print in both forms, return and loop control", () => {
  assert.equal(ast("print x; print(y);"), "(print x) (print y)");
  assert.equal(ast("return; return a;"), "(return) (return a)");
  assert.equal(ast("for i in range(3) { break; continue; }"), "(for i (call range 3) (block (break) (continue)))");
});

test("if / elif / else and braceless if", () => {
  assert.equal(
    ast("if (a) { b = 1; } elif (c) { d = 2; } else { e = 3; }"),
    "(if a (block (= b 1)) c (block (= d 2)) (else (block (= e 3))))",
  );
  assert.equal(ast("if (a) b = 1;"), "(if a (block (= b 1)))");
  assert.equal(ast("if (a) { } ;"), "(if a (block)) (empty)");
});

test("keywords are case-insensitive", () => {
  assert.equal(ast("IF (a AND b) { PRINT c; } ELSE { RETURN d; }"), "(if (and a b) (block (print c)) (else (block (return d))))");
});

test("for-in over a call result and no space before brace", () => {
  assert.equal(ast("for key in keys(params){ put(t, key, 1); }"), "(for key (call keys params) (block (call put t key 1)))");
});

test("comments are collected and do not affect parsing", () => {
  const result = parse("// head\na = 1; /* mid\nblock */ b = 2; // tail");
  assert.deepEqual(result.diagnostics, []);
  assert.equal(sexpr(result.program), "(= a 1) (= b 2)");
  assert.deepEqual(result.comments.map((c) => c.text), ["// head", "/* mid\nblock */", "// tail"]);
});

test("nodes carry source offsets", () => {
  const result = parse("abc = 12;");
  const stmt = result.program.body[0];
  assert.equal(stmt.kind, "Assign");
  if (stmt.kind !== "Assign") return;
  assert.deepEqual([stmt.target.start, stmt.target.end], [0, 3]);
  assert.deepEqual([stmt.value.start, stmt.value.end], [6, 8]);
  assert.deepEqual([stmt.start, stmt.end], [0, 9]);
});

test("undocumented constructs parse but are reported as undocumented-syntax", () => {
  const cases: [string, string, string][] = [
    ["x = a && b;", "(= x (and a b))", "&&"],
    ["x = a || b;", "(= x (or a b))", "||"],
    ["x = a != b;", "(= x (<> a b))", "!="],
    ["x = !a;", "(= x (not a))", "!"],
    ["if (a) { } else if (b) { }", "(if a (block) b (block))", "else if"],
    ["while (a) { b = 1; }", "(while a (block (= b 1)))", "while"],
  ];
  for (const [source, expected, token] of cases) {
    const result = parse(source);
    assert.equal(sexpr(result.program), expected, source);
    assert.equal(result.diagnostics.length, 1, source);
    assert.equal(result.diagnostics[0].code, "undocumented-syntax", source);
    assert.ok(result.diagnostics[0].message.includes(token), `${source}: ${result.diagnostics[0].message}`);
  }
});

test("a missing semicolon is one syntax error and parsing continues", () => {
  const result = parse("a = 1\nb = 2;");
  assert.equal(result.diagnostics.length, 1);
  assert.equal(result.diagnostics[0].code, "syntax");
  assert.match(result.diagnostics[0].message, /';'/);
  assert.equal(sexpr(result.program), "(= a 1) (= b 2)");
});

test("an invalid expression recovers at the next statement", () => {
  const result = parse("a = ; b = 2; c = 3;");
  assert.equal(result.diagnostics.filter((d) => d.code === "syntax").length, 1);
  assert.ok(sexpr(result.program).includes("(= b 2) (= c 3)"));
});

test("unterminated string and block comment are reported", () => {
  assert.ok(parse('a = "abc;').diagnostics.some((d) => d.code === "syntax" && /string/i.test(d.message)));
  assert.ok(parse("a = 1; /* never closed").diagnostics.some((d) => d.code === "syntax" && /comment/i.test(d.message)));
});

test("unbalanced braces are reported", () => {
  assert.ok(parse("if (a) { b = 1;").diagnostics.some((d) => d.code === "syntax"));
  assert.ok(parse("a = 1; }").diagnostics.some((d) => d.code === "syntax"));
});

test("makeurlparam takes names in single quotes, and only there", () => {
  assert.equal(ast("p = makeurlparam({'a': x, 'b': \"1\"});"), '(= p (call makeurlparam (array - x "1")))');
  for (const bad of ["p = {'a': 1};", "p = 'a';", "p = makeurlparam({'a' x});", "p = makeurlparam({x});", "p = makeurlparam({'a':"]) assert.ok(parse(bad).diagnostics.length > 0, bad);
});

test("constants between dollar signs are read as the constant", () => {
  assert.equal(ast("a = integer[]{$BM_UNCHANGED_NUM$, 21};"), "(= a (array integer $BM_UNCHANGED_NUM$ 21))");
  assert.ok(parse("a = $BM_REASON_STATUS_PENDING$;").diagnostics.length > 0);
  assert.ok(parse("a = $x;").diagnostics.length > 0);
  assert.ok(parse("a = $BM_UNCHANGED_NUM;").diagnostics.length > 0);
});
