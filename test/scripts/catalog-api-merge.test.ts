import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADDITIONS } from "../../scripts/catalog/api-additions.ts";
import { mergeApi, parseApiSyntax, withoutClutter } from "../../scripts/catalog/api-merge.ts";
import type { CatalogEntry } from "../../scripts/catalog/parse.ts";
import { createCatalog } from "../../src/shared/catalog.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { functionKey } from "../../src/shared/function-library.ts";
import { parse } from "../../src/shared/parser.ts";
import { functionRule } from "../../src/shared/rules/functions.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
const raw = read("resources/catalog.json") as RawCatalog;
const before = read("backups/built-in-functions-0.1.92/catalog.json") as RawCatalog;
const catalog = createCatalog(raw);

const entry = (over: Partial<CatalogEntry>): CatalogEntry => ({
  name: "round", category: "Math", sourceUrl: "", description: "Ours.", syntaxes: ["round(x)"], parameters: [], returnType: "Float", remarks: [], examples: [], hasImageExamples: false, ...over,
});

test("parseApiSyntax keeps array types and marks optional parameters", () => {
  assert.deepEqual(parseApiSyntax("String[] f(Date d, [String[] names, [Boolean b]])"), {
    returnType: "String[]",
    parameters: [
      { name: "d", type: "Date", optional: false },
      { name: "names", type: "String[]", optional: true },
      { name: "b", type: "Boolean", optional: true },
    ],
  });
});

test("the API wins on syntax and types; our descriptions, notes and examples stay", () => {
  const source = entry({ parameters: [{ name: "x", type: "", description: "Our text." }], remarks: ["Our note."], examples: ["old = round(1.5, 0);"] });
  const merged = mergeApi(source, { round: ["Float round(Float x, Integer y)"] });
  assert.deepEqual(merged.syntaxes, ["Float round(Float x, Integer y)"]);
  assert.deepEqual(merged.parameters[0], { name: "x", type: "Float", description: "Our text." });
  assert.equal(merged.description, "Ours.");
  assert.ok(merged.remarks.includes("Our note."));
  assert.ok(merged.examples.includes("old = round(1.5, 0);"));
});

test("a pair of parameters inside one bracket is optional together", () => {
  assert.deepEqual(parseApiSyntax("f(Date d, [String[] a, String b, [Boolean c]])").parameters.map((p) => p.optional), [false, true, true, true]);
});

test("every entry has a syntax or is a constant, and no note contradicts the return type", () => {
  for (const fn of raw.functions) {
    if (fn.category !== "Constants" && !/^j?NaN$/.test(fn.name)) assert.ok(fn.syntaxes.length > 0, fn.name);
    if (fn.name !== "invoke") assert.ok(!fn.remarks.some((r) => /^Return Type:/i.test(r)), fn.name);
  }
  assert.doesNotMatch(JSON.stringify(catalog.lookup("generatehmacmessage")?.entry), /eaf3702517/);
});

test("page footers and empty headings are removed", () => {
  const cleaned = withoutClutter(entry({ remarks: ["| 26D What's New | Customer Support | Copyright © 2026 |", "Example:", "Real note."] }));
  assert.deepEqual(cleaned.remarks, ["Real note."]);
  assert.doesNotMatch(JSON.stringify(raw), /Customer Support \| Contact Us/);
});

test("no example or longer explanation of 0.1.92 is lost", () => {
  const now = new Map(raw.functions.map((f) => [`${f.name}|${f.variant ?? ""}`, JSON.stringify(f)]));
  const clutter = /What's New|Customer Support|^NULL and blank/;
  // Oracle's text for min was copied from max.
  const wrong = "This is the given array you will use to find the max value.";
  for (const old of before.functions) {
    const text = now.get(`${old.name}|${old.variant ?? ""}`) ?? "";
    const kept = [...old.examples, ...[...old.remarks, ...old.parameters.map((p) => p.description)].filter((t) => t.length > 60 && !clutter.test(t) && t !== wrong)].filter((t) => !(ADDITIONS[functionKey(old)]?.wrongTexts ?? []).some((w) => t.includes(w)));
    for (const value of kept) assert.ok(text.includes(JSON.stringify(value).slice(1, -1)), `${old.name}: ${value.slice(0, 80)}`);
  }
});

test("every callable function has an example short enough for the hover", () => {
  for (const fn of raw.functions) {
    if (fn.category === "Constants" || /^j?NaN$/.test(fn.name)) continue;
    assert.ok(fn.examples.some((e) => e.length <= 700), fn.name);
  }
});

test("our own examples parse and use the documented arguments", () => {
  for (const [name, addition] of Object.entries(ADDITIONS)) {
    // strtodate: Oracle's own example, not a complete statement.
    if (name === "strtodate") continue;
    for (const example of addition.examples ?? []) {
      const parsed = parse(example);
      assert.deepEqual(parsed.diagnostics, [], `${name}: ${example}`);
      const problems = functionRule({ program: parsed.program, catalog, options: { standards: { deprecatedFunction: false } } } as never);
      assert.deepEqual(problems.map((p) => p.message), [], `${name}: ${example}`);
    }
  }
});

test("calls with every argument the API documents are accepted", () => {
  const accepts: Record<string, [number, number]> = {
    urldata: [2, 7],
    gettabledata: [2, 6],
    makeurlparam: [1, 1],
    generatehmacmessage: [2, 3],
    urldatabyget: [3, 6],
    urldatabypost: [3, 7],
    urldatabypostasync: [4, 8],
    urlmultipartbypost: [2, 6],
    gettransaction: [1, 3],
    globaldictset: [2, 4],
    addtotransaction: [1, 4],
    addpartstotransaction: [1, 4],
    round: [2, 2],
    configureabo: [1, 2],
    getcoveragesupportdict: [0, 0],
    readxmlsingle: [2, 3],
  };
  for (const [name, [min, max]] of Object.entries(accepts)) {
    const fn = catalog.lookup(name);
    assert.deepEqual([fn?.arityKnown, fn?.minArgs, fn?.maxArgs], [true, min, max], name);
  }
});
