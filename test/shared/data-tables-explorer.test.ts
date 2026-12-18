import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dataTableDetailViewModel,
  dataTablesExplorerChildren,
  dataTablesMetadataStatus,
} from "../../src/shared/data-tables-explorer.ts";
import type { DataTablesFile, ParsedDataTable } from "../../src/shared/data-tables.ts";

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

describe("dataTablesExplorerChildren", () => {
  it("returns a single not-fetched child when metadata is missing", () => {
    assert.deepEqual(dataTablesExplorerChildren({ status: "missing" }), [{ kind: "not-fetched" }]);
  });

  it("returns a single invalid child when metadata cannot be parsed", () => {
    assert.deepEqual(dataTablesExplorerChildren({ status: "invalid" }), [{ kind: "invalid" }]);
  });

  it("returns sorted table leaves from a DataTablesFile", () => {
    const file: DataTablesFile = {
      fetchedAt: "2026-12-11T00:00:00Z",
      environment: "Dev",
      tables: [
        { name: "Z_Rates", description: "", isLive: false, folder: null, columns: [] },
        { name: "A_Lookup", description: "", isLive: true, folder: null, columns: [] },
      ],
    };
    assert.deepEqual(dataTablesExplorerChildren({ status: "ok", file }), [
      { kind: "table", name: "A_Lookup" },
      { kind: "table", name: "Z_Rates" },
    ]);
  });

  it("returns an empty list when the file has no tables", () => {
    const file: DataTablesFile = { fetchedAt: "", environment: "Dev", tables: [] };
    assert.deepEqual(dataTablesExplorerChildren({ status: "ok", file }), []);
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
