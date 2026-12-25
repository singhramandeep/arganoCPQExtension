import { test } from "node:test";
import assert from "node:assert/strict";
import { carryRowCounts, withRowCount } from "../../src/shared/data-tables.ts";
import type { DataTablesFile, ParsedDataTable } from "../../src/shared/data-tables.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/acme/dev";
const OTHER_ENV = "/ws/acme/test";
const pathOf = (root: string, name: string) => `${root}/developerTools/bmlLibrary/${name}/${name}.bml`;
const FETCHED = "2026-12-10T00:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;

function table(extra: Partial<ParsedDataTable> = {}): ParsedDataTable {
  return {
    name: "Pricing_Lookup",
    description: "",
    isLive: true,
    folder: null,
    columns: [
      { name: "RegionCode", type: "String", description: "", key: true, index: true, order: 1 },
      { name: "UnitPrice", type: "Float", description: "", key: false, index: false, order: 2 },
    ],
    ...extra,
  };
}

function setup(code: string, tables: ParsedDataTable[] = [table()]) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV, OTHER_ENV]);
  const file: DataTablesFile = { fetchedAt: FETCHED, environment: "Dev", tables };
  index.upsertFile(`${ENV}/metadata/dataTables.json`, JSON.stringify(file));
  index.upsertFile(`${OTHER_ENV}/metadata/dataTables.json`, JSON.stringify(file));
  index.upsertFile(pathOf(ENV, "pricing"), code);
  index.upsertFile(pathOf(ENV, "quote"), 'r = bmql("SELECT RegionCode FROM Pricing_Lookup");\nreturn r;\n');
  index.upsertFile(pathOf(ENV, "other"), 'r = bmql("SELECT a FROM Other_Table");\nreturn r;\n');
  index.upsertFile(pathOf(OTHER_ENV, "elsewhere"), 'r = bmql("SELECT RegionCode FROM Pricing_Lookup");\nreturn r;\n');
  const ctx = createScriptContext({ path: pathOf(ENV, "pricing"), index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return ctx;
}

const QUERY = 'rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE UnitPrice = $p");\nreturn rows;\n';
const tableHover = (code = QUERY, tables?: ParsedDataTable[], now = Date.parse(FETCHED) + DAY) =>
  hoverAt(setup(code, tables), code.indexOf("Pricing_Lookup") + 2, now)?.markdown ?? "";

const fetchLinkArgs = (markdown: string): unknown => JSON.parse(decodeURIComponent(/\[run Fetch Data Tables\]\(command:argano\.bml\.fetchDataTables\?([^)]*)\)/.exec(markdown)?.[1] ?? "null"));

test("a loose file outside every environment, which borrows the only saved tables, links to the environment of those tables", () => {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  const saved = `${ENV}/metadata/dataTables.json`;
  index.upsertFile(saved, JSON.stringify({ fetchedAt: FETCHED, environment: "Dev", tables: [table()] }));
  index.upsertFile("/ws/scratch.bml", QUERY);
  const ctx = createScriptContext({ path: "/ws/scratch.bml", index, catalog, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  const markdown = hoverAt(ctx, QUERY.indexOf("Pricing_Lookup") + 2, Date.parse(FETCHED) + 8 * DAY)?.markdown ?? "";
  assert.deepEqual(fetchLinkArgs(markdown), [{ scriptPath: saved }]);
});

test("the table hover lists every column with type, key and indexed flags", () => {
  const md = tableHover();
  assert.match(md, /\| Column \| Type \| Key \| Indexed \|/);
  assert.match(md, /\| `RegionCode` \| String \| Yes \| Yes \|/);
  assert.match(md, /\| `UnitPrice` \| Float \| No \| No \|/);
});

test("the column table stops at 25 rows and says how many more there are", () => {
  const columns = Array.from({ length: 30 }, (_, i) => ({ name: `C${i}`, type: "String", description: "", key: false, index: false, order: i }));
  const md = tableHover('r = bmql("SELECT C1 FROM Pricing_Lookup");\n', [table({ columns })]);
  assert.match(md, /`C24`/);
  assert.doesNotMatch(md, /`C25`/);
  assert.match(md, /and 5 more columns/);
});

test("the table hover names the indexes, or says the table has none", () => {
  assert.match(tableHover(), /\*\*Indexes\*\*: `RegionCode`/);
  const noIndex = table({ columns: [{ name: "A", type: "String", description: "", key: false, index: false, order: 1 }] });
  assert.match(tableHover('r = bmql("SELECT A FROM Pricing_Lookup");\n', [noIndex]), /\*\*Indexes\*\*: none, so every `bmql` lookup scans the table/);
});

test("the table hover shows when the metadata was fetched and flags it after 7 days", () => {
  assert.match(tableHover(), /\*\*Fetched\*\*: 2026-12-10/);
  assert.doesNotMatch(tableHover(), /Stale/);
  const stale = tableHover(QUERY, undefined, Date.parse(FETCHED) + 8 * DAY);
  assert.match(stale, /Stale/);
  assert.deepEqual(fetchLinkArgs(stale), [{ scriptPath: pathOf(ENV, "pricing") }], "the link names the script, so nothing is asked");
});

test("the table hover shows a cached row count with its date", () => {
  const md = tableHover(QUERY, [table({ rowCount: 1234, rowCountAt: "2026-12-11T09:00:00.000Z" })]);
  assert.match(md, /\*\*Rows\*\*: 1,234 \(as of 2026-12-11\)/);
  assert.doesNotMatch(tableHover(), /\*\*Rows\*\*/);
});

test("the table hover lists the scripts in this environment that query the table", () => {
  const md = tableHover();
  assert.match(md, /Used by 2 scripts/);
  assert.match(md, /\[pricing\]\(file:\/\/\/ws\/acme\/dev\/developerTools\/bmlLibrary\/pricing\/pricing\.bml\)/);
  assert.match(md, /\[quote\]/);
  assert.doesNotMatch(md, /elsewhere|other\]/);
});

test("the table hover repeats the unindexed WHERE warning for this query", () => {
  assert.match(tableHover(), /WHERE filters on `UnitPrice`, which is not indexed/);
  const indexed = 'rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE RegionCode = $r");\n';
  assert.doesNotMatch(tableHover(indexed), /not indexed/);
});

test("the column hover shows its position, and an unknown column says so", () => {
  const code = 'rows = bmql("SELECT UnitPrice, Nope FROM Pricing_Lookup");\n';
  const ctx = setup(code);
  assert.match(hoverAt(ctx, code.indexOf("UnitPrice") + 2)?.markdown ?? "", /\*\*Order\*\*: 2/);
  assert.match(hoverAt(ctx, code.indexOf("Nope") + 1)?.markdown ?? "", /not a column of `Pricing_Lookup`/);
});

test("withRowCount stores a count on one table and carryRowCounts keeps counts across a re-fetch", () => {
  const file: DataTablesFile = { fetchedAt: FETCHED, environment: "Dev", tables: [table(), table({ name: "Other" })] };
  const counted = withRowCount(file, "pricing_lookup", 7, "2026-12-11T00:00:00.000Z");
  assert.equal(counted.tables[0].rowCount, 7);
  assert.equal(counted.tables[0].rowCountAt, "2026-12-11T00:00:00.000Z");
  assert.equal(counted.tables[1].rowCount, undefined);
  const refetched: DataTablesFile = { fetchedAt: "2026-12-12T00:00:00.000Z", environment: "Dev", tables: [table()] };
  assert.equal(carryRowCounts(counted, refetched).tables[0].rowCount, 7);
});
