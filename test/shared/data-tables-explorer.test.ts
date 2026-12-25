import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dataTableDetailViewModel,
  dataTablesExplorerChildren,
  dataTablesMetadataStatus,
} from "../../src/shared/data-tables-explorer.ts";
import type { DataTableFolderNode, DataTableNode } from "../../src/shared/data-tables-explorer.ts";
import type { DataTableUsageFile } from "../../src/shared/data-table-usage.ts";
import type { ParsedDataTable } from "../../src/shared/data-tables.ts";

describe("dataTablesMetadataStatus", () => {
  it("reports missing when there is no file text", () => {
    assert.deepEqual(dataTablesMetadataStatus(null), { status: "missing" });
  });

  it("reports invalid when JSON is corrupt or lacks tables", () => {
    assert.equal(dataTablesMetadataStatus("{").status, "invalid");
    assert.equal(dataTablesMetadataStatus("{}").status, "invalid");
  });

  it("reports ok with a parsed file when tables is present", () => {
    const status = dataTablesMetadataStatus(JSON.stringify({ tables: [{ name: "T", description: "", isLive: true, folder: null, columns: [] }] }));
    assert.equal(status.status, "ok");
    if (status.status === "ok") assert.equal(status.file.tables[0]?.name, "T");
  });
});

const col = (name: string, key = false, index = false) => ({ name, type: "String", description: "", key, index, order: null });
const table = (name: string, extra: Partial<ParsedDataTable> = {}): ParsedDataTable => ({ name, description: "", isLive: true, folder: null, columns: [col("code"), col("region", false, true)], ...extra });
const query = (whereColumns: string[], sql = `SELECT code FROM t${whereColumns.length > 0 ? ` WHERE ${whereColumns.map((c) => `${c} = $v`).join(" AND ")}` : ""}`) => ({ line: 1, sql, dynamic: false, verb: "SELECT" as const, whereColumns });
const usageOf = (tables: Record<string, ReturnType<typeof query>[]>): DataTableUsageFile => ({
  version: 1,
  analyzedAt: "2026-12-18T00:00:00Z",
  tables: Object.fromEntries(Object.entries(tables).map(([name, queries]) => [name, { scripts: queries.length === 0 ? [] : [{ relativePath: "a.bml", label: "a", queries }] }])),
});
const folders = (tables: ParsedDataTable[], usage: DataTableUsageFile | null = null): DataTableFolderNode[] =>
  dataTablesExplorerChildren({ status: "ok", file: { fetchedAt: "", environment: "Dev", tables } }, usage).filter((c) => c.kind === "folder");
const row = (one: ParsedDataTable, usage: DataTableUsageFile | null = null): DataTableNode => folders([one], usage)[0].tables[0];

describe("dataTablesExplorerChildren", () => {
  it("returns a single not-fetched child when metadata is missing", () => {
    assert.deepEqual(dataTablesExplorerChildren({ status: "missing" }), [{ kind: "not-fetched" }]);
  });

  it("returns a single invalid child when metadata cannot be parsed", () => {
    assert.deepEqual(dataTablesExplorerChildren({ status: "invalid" }), [{ kind: "invalid" }]);
  });

  it("returns an empty list when the file has no tables", () => {
    assert.deepEqual(dataTablesExplorerChildren({ status: "ok", file: { fetchedAt: "", environment: "Dev", tables: [] } }), []);
  });

  describe("folders", () => {
    it("come in the order _default, then by name, with their number of tables", () => {
      const got = folders([table("Z", { folder: "zones" }), table("B", { folder: "_default" }), table("P", { folder: "Pricing" }), table("A"), table("E", { folder: "" })]);
      assert.deepEqual(got.map((f) => [f.name, f.description, f.tables.map((t) => t.name)]), [
        ["_default", "3", ["A", "B", "E"]],
        ["Pricing", "1", ["P"]],
        ["zones", "1", ["Z"]],
      ]);
    });

    it("have a warning mark that says how many tables have a missing index or undeployed changes", () => {
      const tables = [table("NoIndex"), table("Draft", { hasUndeployedChanges: true }), table("Fine"), table("Quiet", { folder: "quiet" })];
      const [first, quiet] = folders(tables, usageOf({ NoIndex: [query(["code"])], Fine: [query(["region"])] }));
      assert.equal(first.warning, true);
      assert.match(first.tooltip, /2 of 3 tables have a missing index or undeployed changes/);
      assert.equal(quiet.warning, false, "a table that no script uses is no reason for a warning");
      assert.equal(quiet.tooltip, "1 table");
    });
  });

  describe("table rows", () => {
    it("are red with undeployed changes, orange with a missing index, muted when unused and unmarked otherwise", () => {
      const usage = usageOf({ NoIndex: [query(["code"])], Both: [query(["code"])], Plain: [query(["region"])], Unused: [] });
      const look = (one: ParsedDataTable) => [row(one, usage).severity, row(one, usage).description];
      assert.deepEqual(look(table("Both", { hasUndeployedChanges: true })), ["error", "undeployed · 1 missing idx"]);
      assert.deepEqual(look(table("NoIndex")), ["warning", "1 missing idx"]);
      assert.deepEqual(look(table("Unused")), ["muted", "unused"]);
      assert.deepEqual(look(table("Absent")), ["muted", "unused"]);
      assert.deepEqual(look(table("Plain")), ["none", ""]);
    });

    it("say in the tooltip what is wrong and how many scripts use the table", () => {
      const tip = row(table("Both", { hasUndeployedChanges: true }), usageOf({ Both: [query(["code"])] })).tooltip;
      for (const part of [/Has undeployed changes/, /Missing indexes: code/, /Used in 1 script\b/]) assert.match(tip, part);
    });

    it("say to optimize the indexes when all 5 places are filled and one is missing, without naming one to replace", () => {
      const full = table("Full", { columns: [col("code"), ...["a", "b", "c", "d", "e"].map((n) => col(n, false, true))] });
      const usage = usageOf({ Full: [query(["code"])] });
      assert.match(row(full, usage).tooltip, /All 5 index places are used\. Optimize the indexes of this table\./);
      assert.doesNotMatch(row(full, usage).tooltip, /replace|remove/i);
      assert.doesNotMatch(row(table("Free"), usageOf({ Free: [query(["code"])] })).tooltip, /All 5/);
    });
  });

  describe("indexes", () => {
    const states = (one: ParsedDataTable, usage: DataTableUsageFile | null) => row(one, usage).indexes.map((i) => [i.name, i.state, i.description]);

    it("are used, unused or missing, with the number of queries; keys are not listed", () => {
      const one = table("T", { columns: [col("code"), col("region", false, true), col("zone", false, true), col("id", true)] });
      assert.deepEqual(states(one, usageOf({ T: [query(["region"]), query(["region", "code"]), query(["REGION"])] })), [
        ["region", "used", "used, 3 queries"],
        ["zone", "unused", "unused"],
        ["code", "missing", "missing, 1 query"],
      ]);
    });

    it("match table and column names without regard to case", () => {
      assert.deepEqual(states(table("Rates"), usageOf({ RATES: [query(["Region"])] })), [["region", "used", "used, 1 query"]]);
    });

    it("are not certain while the scripts were never analyzed", () => {
      const [index] = row(table("T"), null).indexes;
      assert.equal(index.state, "uncertain");
      assert.match(index.tooltip, /scripts were not analyzed yet/i);
    });

    it("are not certain when a query builds its WHERE clause while it runs, unless another query uses them", () => {
      for (const sql of ["SELECT code FROM T WHERE $where", "SELECT code FROM T WHERE <dynamic>", "SELECT code FROM T WHERE code = 'x' <dynamic>", "SELECT code FROM T <dynamic>", "DELETE FROM T WHERE $where"]) {
        const [index] = row(table("T"), usageOf({ T: [query([], sql)] })).indexes;
        assert.equal(index.state, "uncertain", sql);
        assert.match(index.tooltip, /builds its WHERE clause while it runs/);
        assert.equal(row(table("T"), usageOf({ T: [query([], sql), query(["region"])] })).indexes[0].state, "used", sql);
      }
    });

    it("stay unused when only values, columns or SET parts are filled in while the query runs, or there is no WHERE", () => {
      for (const sql of [
        "SELECT code FROM T",
        "SELECT $columns FROM T",
        "SELECT code FROM T WHERE code = $v",
        "SELECT code FROM T WHERE code = <dynamic>",
        "SELECT code FROM T WHERE code IN $list ORDER BY <dynamic>",
        "SELECT code FROM T WHERE code IN (<dynamic>, $b)",
        "SELECT code FROM T WHERE code NOT LIKE $pattern",
        "SELECT code FROM T WHERE $useCode AND code = $v",
        "UPDATE T SET $set WHERE code = $v",
        "INSERT INTO T (code) VALUES ($v)",
      ]) assert.equal(row(table("T"), usageOf({ T: [query([], sql)] })).indexes[0].state, "unused", sql);
    });

    it("are not listed at all for a table without indexes and missing indexes", () => {
      assert.deepEqual(row(table("T", { columns: [col("id", true)] }), usageOf({ T: [query([])] })).indexes, []);
    });
  });

  describe("large tables", () => {
    const counted = (name: string, rowCount: number, extra: Partial<ParsedDataTable> = {}) => table(name, { rowCount, rowCountAt: "2026-12-20T10:00:00Z", ...extra });

    it("show their number of records; 5,000 is not large and 5,001 is", () => {
      const usage = usageOf({ T: [query(["region"])] });
      assert.deepEqual([row(counted("T", 5001), usage).large, row(counted("T", 5001), usage).description], [true, "5,001 records"]);
      assert.deepEqual([row(counted("T", 5000), usage).large, row(counted("T", 5000), usage).description], [false, ""]);
    });

    it("never change the colour of the row", () => {
      assert.equal(row(counted("T", 9000), usageOf({ T: [query(["region"])] })).severity, "none");
      assert.equal(row(counted("T", 9000), usageOf({ T: [query(["code"])] })).severity, "warning");
    });

    it("say in the tooltip that queries may be slow when an index is missing", () => {
      assert.match(row(counted("T", 9000), usageOf({ T: [query(["code"])] })).tooltip, /queries may be slow/i);
      assert.doesNotMatch(row(counted("T", 9000), usageOf({ T: [query(["region"])] })).tooltip, /slow/i);
      assert.doesNotMatch(row(counted("T", 10), usageOf({ T: [query(["code"])] })).tooltip, /slow/i);
    });

    it("come first in their folder when an index is missing, the rest by name", () => {
      const tables = [counted("A", 9000), table("B"), counted("Z", 9000), counted("Y", 7000)];
      const usage = usageOf({ A: [query(["region"])], B: [query(["code"])], Y: [query(["code"])], Z: [query(["code"])] });
      assert.deepEqual(folders(tables, usage)[0].tables.map((t) => t.name), ["Y", "Z", "A", "B"]);
    });

    it("every table has its number of records and the date in the tooltip, or says that it is not known", () => {
      assert.match(row(counted("T", 12)).tooltip, /Records: 12 \(counted on 2026-12-20\)/);
      assert.match(row(table("T")).tooltip, /Records: not known/);
    });
  });
});

describe("dataTableDetailViewModel", () => {
  it("maps a ParsedDataTable into webview header and column rows", () => {
    const table: ParsedDataTable = {
      name: "Pricing_Lookup",
      description: "Regional pricing",
      isLive: true,
      hasUndeployedChanges: false,
      deployedDate: "2026-11-01T12:00:00Z",
      dateModified: "2026-11-02T08:30:00Z",
      dateCreated: "2026-01-15T10:00:00Z",
      folder: "pricingFolder",
      columns: [
        { name: "Region", type: "String", description: "ISO", key: true, index: true, order: 1 },
        { name: "Amount", type: "Float", description: "", key: false, index: false, order: 2 },
      ],
    };
    assert.deepEqual(dataTableDetailViewModel(table), {
      name: "Pricing_Lookup",
      description: "Regional pricing",
      state: "Live",
      deployLabel: "Deployed",
      columnCount: 2,
      deployedDate: "2026-11-01T12:00:00Z",
      dateModified: "2026-11-02T08:30:00Z",
      dateCreated: "2026-01-15T10:00:00Z",
      folder: "pricingFolder",
      columns: [
        { name: "Region", type: "String", description: "ISO", key: true, indexed: true, missingIndex: false },
        { name: "Amount", type: "Float", description: "", key: false, indexed: false, missingIndex: false },
      ],
      usageStatus: "not-analyzed",
      analyzedAt: null,
      usedInScripts: [],
      missingIndexes: [],
    });
  });

  it("labels Standard tables and undeployed changes", () => {
    const table: ParsedDataTable = {
      name: "Draft",
      description: "",
      isLive: false,
      hasUndeployedChanges: true,
      folder: null,
      columns: [],
    };
    const model = dataTableDetailViewModel(table);
    assert.equal(model.state, "Standard");
    assert.equal(model.deployLabel, "Has undeployed changes");
    assert.equal(model.columnCount, 0);
    assert.equal(model.folder, null);
  });
});
