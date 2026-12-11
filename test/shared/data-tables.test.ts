import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDataTablesFile,
  parseDataTableFieldItem,
  parseDataTableItem,
  parseDataTablesJson,
} from "../../src/shared/data-tables.ts";

describe("data-tables parser", () => {
  it("parses a raw CPQ data table object", () => {
    const parsed = parseDataTableItem({
      id: 101,
      name: "Pricing_Lookup",
      description: "Regional pricing tiers",
      isLive: true,
      hasUndeployedChanges: false,
      deployedDate: "2026-11-01T12:00:00Z",
      dateModified: "2026-11-02T08:30:00Z",
      dateCreated: "2026-01-15T10:00:00Z",
      folder: { variableName: "pricingFolder" },
    });
    assert.deepEqual(parsed, {
      name: "Pricing_Lookup",
      description: "Regional pricing tiers",
      isLive: true,
      hasUndeployedChanges: false,
      deployedDate: "2026-11-01T12:00:00Z",
      dateModified: "2026-11-02T08:30:00Z",
      dateCreated: "2026-01-15T10:00:00Z",
      folder: "pricingFolder",
      columns: [],
    });
  });

  it("returns null for invalid or unnamed data table items", () => {
    assert.equal(parseDataTableItem(null), null);
    assert.equal(parseDataTableItem({}), null);
    assert.equal(parseDataTableItem({ name: "   " }), null);
  });

  it("parses a raw CPQ data table field (column) object", () => {
    const col = parseDataTableFieldItem({
      id: 55,
      name: "RegionCode",
      type: "String",
      description: "ISO region code",
      key: true,
      index: true,
      order: 2,
    });
    assert.deepEqual(col, {
      name: "RegionCode",
      type: "String",
      description: "ISO region code",
      key: true,
      index: true,
      order: 2,
    });
  });

  it("handles missing optional field properties cleanly", () => {
    const col = parseDataTableFieldItem({ name: "Amount" });
    assert.deepEqual(col, {
      name: "Amount",
      type: "",
      description: "",
      key: false,
      index: false,
      order: null,
    });
  });

  it("builds a sorted DataTablesFile with columns sorted by order then name", () => {
    const file = buildDataTablesFile(
      "Dev",
      [
        { name: "Z_Table", description: "", isLive: false },
        { name: "A_Table", description: "First", isLive: true, folder: { variableName: "core" } },
      ],
      new Map([
        ["A_Table", [{ name: "ColB", type: "Float", order: 2 }, { name: "ColA", type: "String", key: true, order: 1 }]],
        ["Z_Table", [{ name: "Id", type: "Integer", key: true, index: true }]],
      ]),
      "2026-12-10T00:00:00.000Z",
    );
    assert.equal(file.environment, "Dev");
    assert.equal(file.fetchedAt, "2026-12-10T00:00:00.000Z");
    assert.deepEqual(file.tables.map((t) => t.name), ["A_Table", "Z_Table"]);
    assert.deepEqual(file.tables[0].columns.map((c) => c.name), ["ColA", "ColB"]);
    assert.equal(file.tables[0].columns[0].key, true);
  });

  it("round-trips through parseDataTablesJson and rejects malformed JSON", () => {
    const file = buildDataTablesFile("QA", [{ name: "Rates" }], new Map([["Rates", [{ name: "Rate", type: "Float" }]]]), "2026-12-10T00:00:00.000Z");
    const parsed = parseDataTablesJson(JSON.stringify(file));
    assert.deepEqual(parsed, file);
    assert.equal(parseDataTablesJson("not json"), null);
    assert.equal(parseDataTablesJson(JSON.stringify({ tables: "nope" })), null);
  });
});
