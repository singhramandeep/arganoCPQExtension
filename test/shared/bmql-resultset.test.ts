import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DIAGNOSTIC_CODES } from "../../src/shared/diagnostics.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { buildIndex, catalog, metaJson, utilPath } from "../helpers/script.ts";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

function run(code: string) {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS });
}

function byCode(code: string, diagCode: string) {
  return run(code).filter((d) => d.code === diagCode);
}

test("clean BMQL SELECT + get() loop produces no resultset diagnostics", () => {
  const code = [
    'x = "1";',
    'rcrd = bmql("Select TransactionNumber,TransactionName from VersionDetails where Bs_Id=$x");',
    "for record in rcrd {",
    '  tNumber = get(record, "TransactionNumber");',
    '  tName = get(record, "TransactionName");',
    "  break;",
    "}",
    'return tNumber + tName;',
  ].join("\n");
  assert.equal(byCode(code, "bmql-get-unselected-column").length, 0);
  assert.equal(byCode(code, "bmql-duplicate-column").length, 0);
  assert.equal(byCode(code, "bmql-unused-select-column").length, 0);
});

test("get() of a column not in SELECT is an error", () => {
  const code = [
    'rcrd = bmql("SELECT TransactionNumber FROM VersionDetails");',
    "for record in rcrd {",
    '  tNumber = get(record, "TransactionNumber");',
    '  tName = get(record, "TransactionName");',
    "}",
    "return tNumber + tName;",
  ].join("\n");
  const found = byCode(code, "bmql-get-unselected-column");
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "error");
  assert.match(found[0].message, /TransactionName/);
});

test("column matching is case-insensitive and covers typed getters (getfloat, getint, getdate, getcurrency)", () => {
  const code = [
    'rcrd = bmql("SELECT Price, Qty, EffDate, NetAmt, Name FROM Pricing");',
    "for record in rcrd {",
    '  p = getfloat(record, "price");',
    '  q = getint(record, "QTY");',
    '  d = getdate(record, "effdate");',
    '  n = getcurrency(record, "netamt");',
    '  s = get(record, "NAME");',
    "}",
    "return s;",
  ].join("\n");
  assert.equal(byCode(code, "bmql-get-unselected-column").length, 0);
  assert.equal(byCode(code, "bmql-unused-select-column").length, 0);
});

test("fetching the same column twice in the loop warns (copy-paste bug)", () => {
  const code = [
    'rcrd = bmql("SELECT TransactionNumber, TransactionName FROM VersionDetails");',
    "for record in rcrd {",
    '  tNumber = get(record, "TransactionNumber");',
    '  tName = get(record, "TransactionNumber");',
    "}",
    "return tNumber + tName;",
  ].join("\n");
  assert.equal(byCode(code, "bmql-duplicate-column").length, 1);
  assert.equal(byCode(code, "bmql-duplicate-column")[0].severity, "warning");
  assert.equal(byCode(code, "bmql-unused-select-column").length, 1);
});

test("duplicate column in the SELECT clause itself warns", () => {
  const code = [
    'rcrd = bmql("SELECT TransactionNumber, TransactionNumber FROM VersionDetails");',
    "for record in rcrd {",
    '  tNumber = get(record, "TransactionNumber");',
    "}",
    "return tNumber;",
  ].join("\n");
  assert.equal(byCode(code, "bmql-duplicate-column").length, 1);
});

test("fetching the same column in different if/else branches is NOT flagged as duplicate", () => {
  const code = [
    "c = true;",
    'rcrd = bmql("SELECT TransactionNumber FROM VersionDetails");',
    "for record in rcrd {",
    "  if (c) {",
    '    a = get(record, "TransactionNumber");',
    "  } else {",
    '    b = get(record, "TransactionNumber");',
    "  }",
    "}",
    'return "";',
  ].join("\n");
  assert.equal(byCode(code, "bmql-duplicate-column").length, 0);
  assert.equal(byCode(code, "bmql-unused-select-column").length, 0);
});

test("SELECT * and dynamic get() keys are skipped silently", () => {
  const star = 'rcrd = bmql("SELECT * FROM VersionDetails");\nfor record in rcrd { x = get(record, "Anything"); }\nreturn x;\n';
  assert.equal(byCode(star, "bmql-get-unselected-column").length, 0);
  assert.equal(byCode(star, "bmql-unused-select-column").length, 0);

  const dyn = 'k = "ColA";\nrcrd = bmql("SELECT ColA, ColB FROM T");\nfor record in rcrd { x = get(record, k); }\nreturn x;\n';
  assert.equal(byCode(dyn, "bmql-get-unselected-column").length, 0);
  assert.equal(byCode(dyn, "bmql-unused-select-column").length, 0);
});

test("all three codes are registered in DIAGNOSTIC_CODES and documented in the knowledge base", () => {
  for (const c of ["bmql-get-unselected-column", "bmql-duplicate-column", "bmql-unused-select-column"]) {
    assert.ok(DIAGNOSTIC_CODES.includes(c), `missing code ${c}`);
  }
  assert.match(read("resources/topics/11-data-tables-bmql.md"), /bmql-get-unselected-column/);
  assert.match(read("resources/topics/32-coding-standards.md"), /BMQL SELECT/i);
  assert.match(read("resources/topics/33-anti-patterns.md"), /BMQL SELECT/i);
  assert.match(read("resources/ai/bml.instructions.md"), /bmql-get-unselected-column/);
  assert.match(read("resources/ai/bml-developer.agent.md"), /bmql-get-unselected-column/);
});
