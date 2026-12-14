import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const CATALOG = createCatalog({ version: 1, source: "test", attribution: "test", functions: [] });
const ENV_ROOT = "/ws/acme/dev";
const SCRIPT_PATH = `${ENV_ROOT}/util/pricing/pricing.bml`;

function setupIndex(code: string, withDataTables = true): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV_ROOT]);
  index.upsertFile(SCRIPT_PATH, code);
  if (withDataTables) {
    index.upsertFile(
      `${ENV_ROOT}/metadata/dataTables.json`,
      JSON.stringify({
        fetchedAt: "2026-12-10T00:00:00.000Z",
        environment: "Dev",
        tables: [
          {
            name: "Pricing_Lookup",
            description: "Regional pricing tiers",
            isLive: true,
            hasUndeployedChanges: false,
            deployedDate: "2026-11-01T12:00:00Z",
            dateModified: "2026-11-02T08:30:00Z",
            folder: "pricing",
            columns: [
              { name: "RegionCode", type: "String", description: "ISO region", key: true, index: true, order: 1 },
              { name: "UnitPrice", type: "Float", description: "Base price", key: false, index: false, order: 2 },
            ],
          },
        ],
      }),
    );
  }
  return index;
}

describe("Data Tables LSP integration (completion, hover, diagnostics)", () => {
  it("suggests data table names after FROM inside bmql()", () => {
    const code = 'rows = bmql("SELECT * FROM Pri");';
    const index = setupIndex(code);
    const ctx = createScriptContext({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const offset = code.indexOf("Pri") + 3;
    const items = completionsAt(ctx, offset);
    assert.ok(items.some((i) => i.label === "Pricing_Lookup"));
  });

  it("handles uppercase BMQL, multiple spaces after from, and loose scratch files", () => {
    const code = 'rs=BMQL("Select partNumber from  P");';
    const scratchPath = "/ws/scratch.bml";
    const index = setupIndex(code);
    index.upsertFile(scratchPath, code);
    const ctx = createScriptContext({ path: scratchPath, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const items = completionsAt(ctx, code.indexOf("P") + 1);
    assert.ok(items.some((i) => i.label === "Pricing_Lookup"));
  });

  it("does not offer one environment's data tables to a script in another environment", () => {
    const code = 'rows = bmql("SELECT * FROM Pri");';
    const otherRoot = "/ws/acme/test";
    const otherScript = `${otherRoot}/util/pricing/pricing.bml`;
    const index = setupIndex(code);
    index.setMarkerDirs([ENV_ROOT, otherRoot]);
    index.upsertFile(otherScript, code);
    const ctx = createScriptContext({ path: otherScript, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const items = completionsAt(ctx, code.indexOf("Pri") + 3);
    assert.ok(!items.some((i) => i.label === "Pricing_Lookup"), "Pricing_Lookup belongs to /ws/acme/dev only");
    assert.equal(index.lookupDataTable(otherScript, "Pricing_Lookup"), undefined);
  });

  it("suggests column names with key/index badges in SELECT and WHERE", () => {
    const code = 'rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE Reg");';
    const index = setupIndex(code);
    const ctx = createScriptContext({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const offset = code.indexOf("Reg") + 3;
    const items = completionsAt(ctx, offset);
    const region = items.find((i) => i.label === "RegionCode");
    assert.ok(region !== undefined);
    assert.match(region.detail ?? "", /String/);
    assert.match(region.detail ?? "", /Key/);
    assert.match(region.detail ?? "", /Indexed/);
  });

  it("shows hover details for table name and column name inside bmql()", () => {
    const code = 'rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE RegionCode = $r");';
    const index = setupIndex(code);
    const ctx = createScriptContext({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;

    const tblHover = hoverAt(ctx, code.indexOf("Pricing_Lookup") + 2);
    assert.ok(tblHover !== null);
    assert.match(tblHover.markdown, /Pricing_Lookup/);
    assert.match(tblHover.markdown, /Live \(Deployed\)/);
    assert.match(tblHover.markdown, /2026-11-01T12:00:00Z/);
    assert.match(tblHover.markdown, /Regional pricing tiers/);

    const colHover = hoverAt(ctx, code.indexOf("RegionCode") + 2);
    assert.ok(colHover !== null);
    assert.match(colHover.markdown, /RegionCode/);
    assert.match(colHover.markdown, /\*\*Key\*\*: Yes/);
    assert.match(colHover.markdown, /\*\*Indexed\*\*: Yes/);

    const nonIdxHover = hoverAt(ctx, code.indexOf("UnitPrice") + 2);
    assert.ok(nonIdxHover !== null);
    assert.match(nonIdxHover.markdown, /\*\*Key\*\*: No/);
    assert.match(nonIdxHover.markdown, /\*\*Indexed\*\*: No/);
  });

  it("warns on unknown table and unknown column when dataTables.json is present", () => {
    const code = [
      'a = bmql("SELECT UnitPrice FROM Missing_Table");',
      'b = bmql("SELECT UnitPrice, BadCol FROM Pricing_Lookup WHERE RegionCode = $r AND BadWhere = 1");',
      'c = bmql("SELECT UnitPrice FROM " + dynamicTbl);',
    ].join("\n");
    const index = setupIndex(code);
    const diags = diagnose({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS });
    const bmqlDiags = diags.filter((d) => d.code === "unknown-data-table" || d.code === "unknown-data-table-column");
    assert.equal(bmqlDiags.length, 3);
    assert.equal(bmqlDiags[0].code, "unknown-data-table");
    assert.match(bmqlDiags[0].message, /Missing_Table/);
    assert.equal(bmqlDiags[1].code, "unknown-data-table-column");
    assert.match(bmqlDiags[1].message, /BadCol/);
    assert.equal(bmqlDiags[2].code, "unknown-data-table-column");
    assert.match(bmqlDiags[2].message, /BadWhere/);
  });

  it("stays silent when dataTables.json has not been fetched", () => {
    const code = 'a = bmql("SELECT Anything FROM AnyTable");';
    const index = setupIndex(code, false);
    const diags = diagnose({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS });
    const bmqlDiags = diags.filter((d) => d.code === "unknown-data-table" || d.code === "unknown-data-table-column");
    assert.equal(bmqlDiags.length, 0);
  });

  it("warns when a WHERE clause filters on a column that is neither indexed nor a key", () => {
    const code = 'a = bmql("SELECT RegionCode FROM Pricing_Lookup WHERE UnitPrice > 10 AND RegionCode = $r");';
    const index = setupIndex(code);
    const diags = diagnose({ path: SCRIPT_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS });
    const unindexed = diags.filter((d) => d.code === "unindexed-where-column");
    assert.equal(unindexed.length, 1);
    assert.equal(unindexed[0].severity, "warning");
    assert.match(unindexed[0].message, /UnitPrice/);
  });
});
