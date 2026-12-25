// The page of one Data table: what the user reads on it and which buttons it has.

import { test } from "node:test";
import assert from "node:assert/strict";
import { dataTableHtml } from "../../src/client/webviews/data-table-html.ts";
import { dataTableDetailViewModel } from "../../src/shared/data-tables-explorer.ts";
import type { ParsedDataTable } from "../../src/shared/data-tables.ts";

const TABLE: ParsedDataTable = { name: "Rates", description: "", isLive: true, folder: "pricing", rowCount: 9000, rowCountAt: "2026-12-20T10:00:00Z", columns: [] };
const USAGE = { version: 1 as const, analyzedAt: "2026-12-21T08:15:00Z", tables: {} };
const page = (old: string[] = [], usage: typeof USAGE | null = USAGE, table = TABLE) => dataTableHtml({ model: dataTableDetailViewModel(table, usage), old, place: null, nonce: "n", cspSource: "c" });

test("one Reanalyze table button replaces Scan scripts and Refresh row count", () => {
  const html = page();
  assert.equal([...html.matchAll(/<button[^>]*>Reanalyze table<\/button>/g)].length, 1);
  assert.doesNotMatch(html, /Scan scripts|Refresh row count/);
  assert.match(html, /postMessage\(\{ type: 'reanalyze' \}\)/);
});

test("opening the page does not ask CPQ for anything", () => {
  const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(page())?.[1] ?? "";
  const sent: unknown[] = [];
  const element = { addEventListener: () => undefined };
  new Function("acquireVsCodeApi", "document", "window", script)(() => ({ postMessage: (m: unknown) => sent.push(m) }), { getElementById: () => element, querySelectorAll: () => [] }, element);
  assert.deepEqual(sent, []);
});

test("the page shows the saved number of records and when the table was last analyzed", () => {
  assert.match(page(), /<dt>Records<\/dt><dd>9,000 \(counted on 2026-12-20\)<\/dd>/);
  assert.match(page(), /<dt>Scripts last analyzed<\/dt><dd>2026-12-21 08:15 UTC<\/dd>/);
  assert.match(page([], USAGE, { ...TABLE, columnsAt: "2026-11-30T09:00:00Z" }), /<dt>Columns and indexes read<\/dt><dd>2026-11-30 09:00 UTC<\/dd>/);
  assert.match(page([], null), /<dt>Scripts last analyzed<\/dt><dd>Never<\/dd>/);
  assert.match(page([], USAGE, { ...TABLE, rowCount: undefined }), /<dt>Records<\/dt><dd>not known<\/dd>/);
});

test("the page names the parts that are old after a Reanalyze table that did not reach CPQ", () => {
  const html = page(["Columns and indexes, from 2026-11-30: HTTP 500 <x>"]);
  assert.match(html, /These parts are old[\s\S]*<li>Columns and indexes, from 2026-11-30: HTTP 500 &lt;x&gt;<\/li>/);
  assert.doesNotMatch(page(), /are old/);
});
