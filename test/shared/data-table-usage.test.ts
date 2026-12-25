import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import {
  analyzeBmqlSql,
  analyzeDataTableUsage,
  computeMissingIndexes,
  extractBmqlQueries,
  parseDataTableUsageJson,
} from "../../src/shared/data-table-usage.ts";
import type { ParsedDataTable } from "../../src/shared/data-tables.ts";

const boardConfig: ParsedDataTable = {
  name: "BoardConfig",
  description: "Board config",
  isLive: false,
  folder: "masterData",
  columns: [
    { name: "IntConfig", type: "String", description: "", key: true, index: true, order: 1 },
    { name: "LeftEnd", type: "String", description: "", key: false, index: false, order: 2 },
    { name: "BrdStr", type: "String", description: "", key: false, index: true, order: 3 },
  ],
};

const pricingTable: ParsedDataTable = {
  name: "Pricing",
  description: "",
  isLive: true,
  folder: null,
  columns: [
    { name: "Code", type: "String", description: "", key: true, index: false, order: 1 },
    { name: "Region", type: "String", description: "", key: false, index: false, order: 2 },
  ],
};

test("analyzeBmqlSql parses SELECT, INSERT, UPDATE, MODIFY, and DELETE", () => {
  const sel = analyzeBmqlSql("SELECT LeftEnd FROM BoardConfig WHERE IntConfig = $id AND LeftEnd = 'A'");
  assert.equal(sel?.verb, "SELECT");
  assert.deepEqual(sel?.tables.map((t) => t.name), ["BoardConfig"]);
  assert.deepEqual(sel?.whereColumns.map((c) => c.column), ["IntConfig", "LeftEnd"]);

  const ins = analyzeBmqlSql("INSERT INTO BoardConfig (IntConfig, LeftEnd) VALUES ($a, $b)");
  assert.equal(ins?.verb, "INSERT");
  assert.deepEqual(ins?.tables.map((t) => t.name), ["BoardConfig"]);
  assert.deepEqual(ins?.whereColumns, []);

  const upd = analyzeBmqlSql("UPDATE BoardConfig SET LeftEnd = $v WHERE BrdStr = $b AND LeftEnd = 'X'");
  assert.equal(upd?.verb, "UPDATE");
  assert.deepEqual(upd?.tables.map((t) => t.name), ["BoardConfig"]);
  assert.deepEqual(upd?.whereColumns.map((c) => c.column), ["BrdStr", "LeftEnd"]);

  const mod = analyzeBmqlSql("MODIFY BoardConfig SET LeftEnd = $v WHERE LeftEnd = $old");
  assert.equal(mod?.verb, "MODIFY");
  assert.deepEqual(mod?.tables.map((t) => t.name), ["BoardConfig"]);
  assert.deepEqual(mod?.whereColumns.map((c) => c.column), ["LeftEnd"]);

  const del = analyzeBmqlSql("DELETE FROM BoardConfig WHERE LeftEnd = $v");
  assert.equal(del?.verb, "DELETE");
  assert.deepEqual(del?.tables.map((t) => t.name), ["BoardConfig"]);
  assert.deepEqual(del?.whereColumns.map((c) => c.column), ["LeftEnd"]);
});

test("analyzeBmqlSql detects JOIN tables and resolves aliased WHERE columns", () => {
  const sql = "SELECT bc.LeftEnd, p.Region FROM BoardConfig bc JOIN Pricing AS p ON bc.IntConfig = p.Code WHERE bc.LeftEnd = $x AND p.Region = 'US'";
  const parsed = analyzeBmqlSql(sql);
  assert.equal(parsed?.verb, "SELECT");
  assert.deepEqual(parsed?.tables, [
    { name: "BoardConfig", alias: "bc" },
    { name: "Pricing", alias: "p" },
  ]);
  assert.deepEqual(parsed?.whereColumns, [
    { alias: "bc", column: "LeftEnd" },
    { alias: "p", column: "Region" },
  ]);
});

test("extractBmqlQueries resolves static, inline concat, local var, stringbuilder, and fieldMap queries", () => {
  const src = [
    `r1 = bmql("SELECT LeftEnd FROM BoardConfig WHERE IntConfig = $a");`,
    `r2 = bmql("SELECT LeftEnd FROM BoardConfig WHERE " + cond);`,
    `q = "UPDATE BoardConfig SET LeftEnd = 'A'";`,
    `q = q + " WHERE LeftEnd = $x";`,
    `r3 = bmql(q);`,
    `sb = stringbuilder();`,
    `sbappend(sb, "DELETE FROM BoardConfig WHERE BrdStr = ", val);`,
    `r4 = bmql(sbtostring(sb));`,
    `fm = dict("string");`,
    `put(fm, "tbl", "BoardConfig");`,
    `r5 = bmql("SELECT LeftEnd FROM $tbl WHERE LeftEnd = $y", dict("string"), fm);`,
    `r6 = bmql(paramSql);`,
  ].join("\n");

  const queries = extractBmqlQueries(parse(src).program, src);
  assert.equal(queries.length, 5);
  assert.equal(queries[0].line, 1);
  assert.equal(queries[0].dynamic, false);
  assert.equal(queries[1].line, 2);
  assert.equal(queries[1].dynamic, true);
  assert.ok(queries[1].sql.includes("<dynamic>"));
  assert.equal(queries[2].line, 5);
  assert.equal(queries[2].dynamic, true);
  assert.ok(queries[2].sql.includes("UPDATE BoardConfig"));
  assert.equal(queries[3].line, 8);
  assert.equal(queries[3].dynamic, true);
  assert.ok(queries[3].sql.includes("DELETE FROM BoardConfig"));
  assert.equal(queries[4].line, 11);
  assert.equal(queries[4].dynamic, true);
  assert.ok(queries[4].sql.includes("FROM BoardConfig"));
});

test("analyzeDataTableUsage groups scripts by table, labels them, and computes missing indexes", () => {
  const scripts = [
    {
      relativePath: "developerTools/bmlLibrary/calcRates/calcRates.bml",
      source: `a = bmql("SELECT LeftEnd FROM BoardConfig WHERE LeftEnd = $x");\nb = bmql("SELECT IntConfig FROM BoardConfig WHERE IntConfig = $y");`,
    },
    {
      relativePath: "commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/validate3PCarrier/validate3PCarrier.bml",
      source: `c = bmql("SELECT bc.LeftEnd FROM BoardConfig bc JOIN Pricing p ON bc.IntConfig = p.Code WHERE bc.LeftEnd = $x AND p.Region = 'EU'");`,
    },
    {
      relativePath: "scratch/helper.bml",
      source: `d = bmql("SELECT BrdStr FROM BoardConfig WHERE BrdStr = $z");`,
    },
  ];

  const report = analyzeDataTableUsage(scripts, [boardConfig, pricingTable], "2026-12-18T00:00:00.000Z");
  const roundTripped = parseDataTableUsageJson(JSON.stringify(report));
  assert.ok(roundTripped !== null);
  assert.equal(roundTripped.analyzedAt, "2026-12-18T00:00:00.000Z");

  const bcUsage = roundTripped.tables["BoardConfig"];
  assert.equal(bcUsage.scripts.length, 3);
  assert.deepEqual(
    bcUsage.scripts.map((s) => ({ label: s.label, count: s.queries.length })),
    [
      { label: "commerce.validate3PCarrier (oraclecpqo)", count: 1 },
      { label: "scratch/helper.bml", count: 1 },
      { label: "util.calcRates", count: 2 },
    ],
  );

  const bcMissing = computeMissingIndexes(boardConfig, bcUsage);
  assert.deepEqual(bcMissing, [
    { column: "LeftEnd", scripts: ["commerce.validate3PCarrier (oraclecpqo)", "util.calcRates"], queries: 2 },
  ]);

  const pricingMissing = computeMissingIndexes(pricingTable, roundTripped.tables["Pricing"]);
  assert.deepEqual(pricingMissing, [
    { column: "Region", scripts: ["commerce.validate3PCarrier (oraclecpqo)"], queries: 1 },
  ]);
});

test("extractBmqlQueries detects bmql in for/if headers, put() with local vars, and clears stale vars", () => {
  const src = [
    `for rec in bmql("SELECT LeftEnd FROM BoardConfig WHERE LeftEnd = $a") {`,
    `  x = rec;`,
    `}`,
    `tbl = "Pricing";`,
    `fm = dict("string");`,
    `put(fm, "t", tbl);`,
    `if (isempty(bmql("SELECT Region FROM $t WHERE Region = 'US'", dict("string"), fm))) {`,
    `  y = 1;`,
    `}`,
    `q = "SELECT LeftEnd FROM BoardConfig";`,
    `q = unknownParam;`,
    `z = bmql(q);`,
  ].join("\n");

  const queries = extractBmqlQueries(parse(src).program, src);
  assert.equal(queries.length, 2);
  assert.equal(queries[0].line, 1);
  assert.ok(queries[0].sql.includes("FROM BoardConfig"));
  assert.equal(queries[1].line, 7);
  assert.ok(queries[1].sql.includes("FROM Pricing"));
});

test("a query text that an if or a loop changes is marked, because another run can filter on other columns", () => {
  const varies = (code: string) => extractBmqlQueries(parse(code).program, code).map((q) => q.varies === true);
  const query = `rows = bmql("SELECT LeftEnd FROM BoardConfig WHERE " + clause);`;
  assert.deepEqual(varies(`clause = "LeftEnd = 1";\n${query}`), [false]);
  assert.deepEqual(varies(`clause = "LeftEnd = 1";\nif (x) {\n\tclause = "BrdStr = 1";\n}\n${query}`), [true]);
  assert.deepEqual(varies(`clause = "LeftEnd = 1";\nfor i in range(3) {\n\tclause = clause + " OR IntConfig = 1";\n}\n${query}`), [true]);
  assert.deepEqual(varies(`clause = "LeftEnd = 1";\nif (x) {\n\tclause = "BrdStr = 1";\n\t${query}\n}`), [false], "inside the branch the text is known");
  assert.deepEqual(varies(`clause = "LeftEnd = 1";\nif (x) {\n\tclause = "BrdStr = 1";\n} elif (y) {\n\tclause = "BrdStr = 1";\n}\n${query}`), [true], "neither branch may run");

  const built = `if (x) {\n\tsb = stringbuilder("SELECT LeftEnd FROM BoardConfig WHERE LeftEnd = 1");\n} else {\n\tsb = stringbuilder("SELECT LeftEnd FROM BoardConfig WHERE BrdStr = 1");\n}\nrows = bmql(sbtostring(sb));`;
  assert.deepEqual(varies(built), [true], "a string builder");

  const mapped = (where: string, first: string, second: string) => `m = dict("string");\nif (x) {\n\tput(m, "w", ${first});\n} else {\n\tput(m, "w", ${second});\n}\nrows = bmql("SELECT LeftEnd FROM BoardConfig WHERE ${where}", ctx, m);`;
  assert.deepEqual(varies(mapped("$w", '"LeftEnd = 1"', '"BrdStr = 1"')), [true], "a condition from a field map");
  assert.deepEqual(varies(mapped("LeftEnd = $w", '"1"', '"2"')), [false], "only a value changes, so the columns are known");
});

test("a field map value that is replaced by an unknown one is not used any more", () => {
  const code = `m = dict("string");\nput(m, "w", "BrdStr = 1");\nput(m, "w", util.condition());\nrows = bmql("SELECT LeftEnd FROM BoardConfig WHERE $w", ctx, m);`;
  assert.equal(extractBmqlQueries(parse(code).program, code)[0].sql, "SELECT LeftEnd FROM BoardConfig WHERE $w");
});
