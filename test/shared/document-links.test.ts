import { test } from "node:test";
import assert from "node:assert/strict";
import { documentLinksOf } from "../../src/shared/features/document-links.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/acme/dev";
const SCRIPT = `${ENV}/developerTools/bmlLibrary/p/p.bml`;
const JSON_PATH = `${ENV}/metadata/dataTables.json`;
const TABLES = JSON.stringify(
  {
    fetchedAt: "2026-12-10T00:00:00.000Z",
    environment: "Dev",
    tables: [
      { name: "First_Table", description: "", isLive: true, folder: null, columns: [] },
      { name: "Pricing_Lookup", description: "", isLive: true, folder: null, columns: [{ name: "RegionCode", type: "String", description: "", key: true, index: true, order: 1 }] },
    ],
  },
  null,
  2,
);

function links(code: string) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  index.upsertFile(JSON_PATH, TABLES);
  index.upsertFile(SCRIPT, code);
  const ctx = createScriptContext({ path: SCRIPT, index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return documentLinksOf(ctx);
}

test("a known table name inside bmql() links to its entry in dataTables.json", () => {
  const code = 'r = bmql("SELECT RegionCode FROM Pricing_Lookup");\n';
  const result = links(code);
  const line = TABLES.split("\n").findIndex((l) => l.includes('"name": "Pricing_Lookup"')) + 1;
  assert.deepEqual(result, [
    { start: code.indexOf("Pricing_Lookup"), end: code.indexOf("Pricing_Lookup") + "Pricing_Lookup".length, target: `file://${JSON_PATH}#L${line}`, tooltip: "Open Pricing_Lookup in dataTables.json" },
  ]);
});

test("unknown tables and scripts without data tables metadata get no links", () => {
  assert.deepEqual(links('r = bmql("SELECT a FROM Nope");\n'), []);
});
