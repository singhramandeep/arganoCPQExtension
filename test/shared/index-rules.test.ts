// One rule decides whether a WHERE column lacks an Index. Each place that tells the user must agree, also for a Key-only column.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { composeAiRules } from "../../src/shared/ai-knowledge.ts";
import { analyzeDataTableUsage } from "../../src/shared/data-table-usage.ts";
import { dataTableDetailViewModel, dataTablesExplorerChildren } from "../../src/shared/data-tables-explorer.ts";
import { buildDataTablesReport } from "../../src/shared/data-tables-report.ts";
import type { DataTablesFile, ParsedDataTable } from "../../src/shared/data-tables.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { isLargeTable, LARGE_TABLE_RECORDS, MAX_INDEXES_PER_TABLE } from "../../src/shared/index-rules.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { dataTableHtml } from "../../src/client/webviews/data-table-html.ts";
import { catalog } from "../helpers/script.ts";

const col = (name: string, key: boolean, index: boolean) => ({ name, type: "String", description: "", key, index, order: null });
const TABLE: ParsedDataTable = {
  name: "Rates",
  description: "",
  isLive: true,
  folder: null,
  columns: [col("KeyOnly", true, false), col("KeyAndIndex", true, true), col("IndexOnly", false, true)],
};
const FILE: DataTablesFile = { fetchedAt: "2026-12-20T00:00:00Z", environment: "DEV", tables: [TABLE] };
const PATH = "/ws/acme/dev/developerTools/bmlLibrary/rates/rates.bml";

/** What each of the five places says about `WHERE <column> = $v`. */
function missingAccordingTo(column: string): Record<string, boolean> {
  const code = `rows = bmql("SELECT IndexOnly FROM Rates WHERE ${column} = $v");\nreturn rows;\n`;
  const usageFile = analyzeDataTableUsage([{ relativePath: "developerTools/bmlLibrary/rates/rates.bml", source: code }], [TABLE]);
  const index = new WorkspaceIndex();
  index.setMarkerDirs(["/ws/acme/dev"]);
  index.upsertFile("/ws/acme/dev/metadata/dataTables.json", JSON.stringify(FILE));
  index.upsertFile(PATH, code);
  const ctx = createScriptContext({ path: PATH, index, catalog, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  const page = dataTableHtml({ model: dataTableDetailViewModel(TABLE, usageFile), old: [], place: null, nonce: "n", cspSource: "c" });
  return {
    tree: JSON.stringify(dataTablesExplorerChildren({ status: "ok", file: FILE }, usageFile)).includes("missing"),
    page: page.includes("Missing index on"),
    report: buildDataTablesReport({ environment: "", authorName: "", generatedAt: "", tables: [TABLE], usageFile }).missingIndexTables.length > 0,
    hover: (hoverAt(ctx, code.indexOf("Rates") + 1)?.markdown ?? "").includes("**Warning**"),
    editor: diagnose({ path: PATH, index, catalog, options: DEFAULT_OPTIONS }).some((d) => d.code === "unindexed-where-column"),
  };
}

const everywhere = (value: boolean) => ({ tree: value, page: value, report: value, hover: value, editor: value });

describe("missing index rule", () => {
  it("reports a WHERE on a Key that is not an Index in every place", () => {
    assert.deepEqual(missingAccordingTo("KeyOnly"), everywhere(true));
  });

  it("reports nothing for an Index, also when the column is a Key too", () => {
    assert.deepEqual(missingAccordingTo("IndexOnly"), everywhere(false));
    assert.deepEqual(missingAccordingTo("KeyAndIndex"), everywhere(false));
  });
});

describe("index limits", () => {
  it("5,000 records is not large and 5,001 is; an unknown number is not large", () => {
    assert.equal(isLargeTable(5000), false);
    assert.equal(isLargeTable(5001), true);
    assert.equal(isLargeTable(undefined), false);
  });

  it("the data tables topic states the same limits as the code", () => {
    const topic = readFileSync(new URL("../../resources/topics/11-data-tables-bmql.md", import.meta.url), "utf8");
    const places = /at most \*\*(\d+) indexes\*\*/.exec(topic);
    const records = /more than \*\*([\d,]+) records\*\*/.exec(topic);
    assert.equal(Number(places?.[1]), MAX_INDEXES_PER_TABLE);
    assert.equal(Number(records?.[1].replace(/,/g, "")), LARGE_TABLE_RECORDS);
    assert.equal(MAX_INDEXES_PER_TABLE, 5);
  });
});

describe("AI rules about indexes", () => {
  const read = (path: string) => readFileSync(new URL(`../../resources/${path}`, import.meta.url), "utf8");
  const rules = read("ai/bml.instructions.md");

  it("the rules and the topic say to filter on an index, always on a large table, and to name the column that needs one", () => {
    for (const text of [rules, read("topics/11-data-tables-bmql.md")]) {
      assert.match(text, /always on a large table/);
      assert.match(text, /key[`]? column is not an index/i);
      assert.match(text, /tell the user which column needs an index/);
    }
  });

  it("no shipped AI text advises to filter on a key", () => {
    const files = ["ai", "topics"].flatMap((dir) => readdirSync(new URL(`../../resources/${dir}/`, import.meta.url)).filter((f) => f.endsWith(".md")).map((f) => `${dir}/${f}`));
    assert.ok(files.length > 30);
    for (const file of files) assert.doesNotMatch(read(file), /filter(ing)? on (a |an )?`?key`?( column)?s?( or|\b(?! column is))/i, file);
  });

  it("Cursor, Antigravity and Claude Code get the same rule from the same text", () => {
    assert.match(composeAiRules(rules, "", false, 3), /always on a large table \(more than 5,000 records/);
  });
});
