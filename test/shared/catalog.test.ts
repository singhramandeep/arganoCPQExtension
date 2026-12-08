import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCatalog, parseSyntax } from "../../src/shared/catalog.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { directCalls } from "../../src/shared/analysis.ts";
import { parse } from "../../src/shared/parser.ts";

const raw = JSON.parse(readFileSync(new URL("../../resources/catalog.json", import.meta.url), "utf8")) as RawCatalog;
const catalog = createCatalog(raw);

test("parseSyntax splits plain parameter lists", () => {
  assert.deepEqual(parseSyntax("adddays", "adddays(date, num_of_days)"), {
    label: "adddays(date, num_of_days)",
    parameters: ["date", "num_of_days"],
    minArgs: 2,
    maxArgs: 2,
    returnType: null,
  });
});

test("parseSyntax handles a leading return type and typed parameters", () => {
  const sig = parseSyntax("getboolean", "Boolean getboolean(Record record, String fieldName)");
  assert.deepEqual(sig?.parameters, ["Record record", "String fieldName"]);
  assert.equal(sig?.returnType, "Boolean");
  assert.equal(sig?.maxArgs, 2);
});

test("parseSyntax supports no-argument calls and returns null for unparsable syntax", () => {
  assert.equal(parseSyntax("getdate", "getdate()")?.maxArgs, 0);
  assert.equal(parseSyntax("x", "no parentheses here"), null);
});

test("parseSyntax treats bracketed parameters as optional and ellipsis as variadic", () => {
  const optional = parseSyntax("f", "f(a, [b])");
  assert.equal(optional?.minArgs, 1);
  assert.equal(optional?.maxArgs, 2);
  const variadic = parseSyntax("sbappend", "sbappend(sb, value, ...)");
  assert.equal(variadic?.maxArgs, Infinity);
});

test("catalog lookup is case-insensitive and exposes docs", () => {
  const fn = catalog.lookup("ISNULL");
  assert.equal(fn?.name, "isnull");
  assert.ok((fn?.description ?? "").length > 0);
  assert.equal(catalog.lookup("definitelyNotAFunction"), undefined);
  assert.ok(catalog.names().includes("jsonput"));
});

test("catalog signatures are derived for well-known functions", () => {
  assert.equal(catalog.lookup("len")?.signatures[0]?.minArgs, 1);
  assert.equal(catalog.lookup("adddays")?.signatures[0]?.maxArgs, 2);
});

test("observed usage widens the documented argument range", () => {
  const widened = createCatalog(raw, { get: { min: 2, max: 3, count: 10 } });
  assert.equal(widened.lookup("get")?.minArgs, 2);
  assert.equal(widened.lookup("get")?.maxArgs, 3, "docs say get(dict, key) but real scripts pass a third argument");
  assert.equal(catalog.lookup("get")?.maxArgs, 2, "without observations the documented range is used");
});

test("with observed usage no call in the examples corpus contradicts the catalog", () => {
  const observed = JSON.parse(readFileSync(new URL("../../resources/arity-observed.json", import.meta.url), "utf8"));
  const withObserved = createCatalog(raw, observed);
  const data = JSON.parse(readFileSync(new URL("../../resources/examples.json", import.meta.url), "utf8")) as { examples: { code: string }[] };
  const violations = new Set<string>();
  let checked = 0;
  for (const example of data.examples) {
    for (const call of directCalls(parse(example.code).program)) {
      const fn = withObserved.lookup(call.name);
      if (fn === undefined || !fn.arityKnown) continue;
      checked++;
      if (call.argCount < fn.minArgs || call.argCount > fn.maxArgs) violations.add(fn.name);
    }
  }
  assert.ok(checked > 5000, `only ${checked} calls were checked`);
  assert.deepEqual([...violations], []);
});
