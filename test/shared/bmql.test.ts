import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bmqlCursorContext, parseBmqlQuery } from "../../src/shared/bmql.ts";

describe("bmql query parser", () => {
  it("extracts table name and SELECT/WHERE/ORDER BY columns with spans", () => {
    const sql = "SELECT UnitPrice, Discount FROM Pricing_Lookup WHERE RegionCode = $region AND Active = 'Y' ORDER BY UnitPrice DESC";
    const parsed = parseBmqlQuery(sql);
    assert.ok(parsed !== null);
    assert.equal(parsed.table?.name, "Pricing_Lookup");
    assert.equal(sql.slice(parsed.table!.start, parsed.table!.end), "Pricing_Lookup");
    assert.deepEqual(parsed.selectColumns.map((c) => c.name), ["UnitPrice", "Discount"]);
    assert.deepEqual(parsed.whereColumns.map((c) => c.name), ["RegionCode", "Active"]);
    assert.deepEqual(parsed.orderByColumns.map((c) => c.name), ["UnitPrice"]);
  });

  it("handles SELECT * without treating * as a column name", () => {
    const parsed = parseBmqlQuery("SELECT * FROM Products WHERE SKU = $sku");
    assert.ok(parsed !== null);
    assert.equal(parsed.table?.name, "Products");
    assert.deepEqual(parsed.selectColumns, []);
    assert.deepEqual(parsed.whereColumns.map((c) => c.name), ["SKU"]);
  });

  it("ignores SQL keywords, string literals, numeric literals, and $bind variables", () => {
    const parsed = parseBmqlQuery("SELECT col1 FROM Tbl WHERE col1 IN ('A', 'B') AND col2 >= 10 AND col3 != $val AND col4 IS NOT NULL LIMIT 50");
    assert.ok(parsed !== null);
    assert.deepEqual(parsed.whereColumns.map((c) => c.name), ["col1", "col2", "col3", "col4"]);
  });

  it("handles SELECT column aliases (AS alias)", () => {
    const parsed = parseBmqlQuery("SELECT UnitPrice AS price, TaxRate tax FROM Pricing");
    assert.ok(parsed !== null);
    assert.deepEqual(parsed.selectColumns.map((c) => c.name), ["UnitPrice", "TaxRate"]);
  });

  it("identifies cursor context for table completion after FROM", () => {
    const sql = "SELECT * FROM Pri";
    const ctx = bmqlCursorContext(sql, sql.length);
    assert.equal(ctx.kind, "table");
    assert.equal(ctx.prefix, "Pri");
  });

  it("identifies cursor context for column completion in SELECT and WHERE", () => {
    const sqlSelect = "SELECT Uni FROM Pricing_Lookup";
    const ctxSelect = bmqlCursorContext(sqlSelect, "SELECT Uni".length);
    assert.equal(ctxSelect.kind, "column");
    assert.equal(ctxSelect.tableName, "Pricing_Lookup");
    assert.equal(ctxSelect.prefix, "Uni");

    const sqlWhere = "SELECT UnitPrice FROM Pricing_Lookup WHERE Reg";
    const ctxWhere = bmqlCursorContext(sqlWhere, sqlWhere.length);
    assert.equal(ctxWhere.kind, "column");
    assert.equal(ctxWhere.tableName, "Pricing_Lookup");
    assert.equal(ctxWhere.prefix, "Reg");
  });

  it("returns none when cursor is on a $bind variable or inside a single-quoted literal", () => {
    const sqlBind = "SELECT UnitPrice FROM Pricing WHERE Region = $reg";
    assert.equal(bmqlCursorContext(sqlBind, sqlBind.length).kind, "none");

    const sqlLit = "SELECT UnitPrice FROM Pricing WHERE Region = 'US";
    assert.equal(bmqlCursorContext(sqlLit, sqlLit.length).kind, "none");
  });
});
