// The legend page: every mark, colour and icon of the Explorer, each explained in words.

import { test } from "node:test";
import assert from "node:assert/strict";
import { legendHtml } from "../../src/client/webviews/legend-html.ts";
import { THEME } from "../../src/client/webviews/theme.ts";
import { INDEX_STATES } from "../../src/shared/index-states.ts";
import { afterDownload, afterResult, presentStatus, scriptHashes, scriptStatus } from "../../src/shared/script-status.ts";
import type { ScriptRecord, ServerAction } from "../../src/shared/script-status.ts";

const html = legendHtml({ nonce: "n", cspSource: "c" });
const body = html.split("<main>")[1].split("</main>")[0];
const rows = [...body.matchAll(/<tr><td>(.*?)<\/tr>/g)].map((m) => m[1]);
const row = (...parts: string[]): string | undefined => rows.find((r) => parts.every((p) => r.includes(p)));

const at = "2026-12-20T10:00:00Z";
const hashes = (text: string): string[] => scriptHashes(text, null);
const result = (record: ScriptRecord | undefined, action: ServerAction, passed = true): ScriptRecord => afterResult(record, { action, hashes: hashes("new"), at, envName: "DEV", passed });

test("every status a script can get in the tree has a row with its mark, colour and words", () => {
  const downloaded = afterDownload(hashes("old")[0], at, "DEV");
  const seen = new Set<string>();
  for (const [record, known] of [[undefined, true], [downloaded, true], [undefined, false]] as const) {
    const records = [record, ...(["validate", "save", "deploy"] as const).flatMap((action) => [result(record, action), result(record, action, false)])];
    for (const r of records) {
      for (const text of ["new", "old"]) {
        const { mark, color, words } = presentStatus(scriptStatus(r, hashes(text), known), r);
        seen.add(words);
        assert.ok(row(`<code>${mark}</code>`, `swatch ${color}`, words), `no row for ${mark} ${color} ${words}`);
      }
    }
  }
  assert.equal(seen.size, 9, "the test reaches every status, with each kind of failure");
});

test("the letters N, M, V and S and the other marks are explained", () => {
  for (const mark of ["N", "M", "V", "S", "!", "✓", "?"]) assert.ok(rows.some((r) => r.startsWith(`<code>${mark}</code></td><td>`) && !r.includes("swatch")), `${mark} is not explained`);
});

test("the four index colours, the marks of a table and the large table icon are explained", () => {
  for (const { word, meaning } of Object.values(INDEX_STATES)) assert.ok(row("swatch", word, meaning), word);
  assert.ok(row("Has undeployed changes", "swatch"));
  assert.match(body, /how many problems/);
  assert.match(row("Large table") ?? "", /more than 5,000 records/);
});

test("the grey of an inactive CPQ user is explained", () => assert.ok(row("swatch grey", "Inactive", "cannot log in")));

test("every colour has its name beside it, and the theme knows it", () => {
  const swatches = [...body.matchAll(/<span class="swatch ([\w-]+)"><\/span>([^<]*)/g)];
  assert.ok(swatches.length > 10);
  for (const [, name, word] of swatches) {
    assert.match(word, /^ [A-Z][a-z]+$/);
    assert.ok(THEME.includes(`.swatch.${name} {`), `${name} is not in the theme`);
  }
  assert.doesNotMatch(body, /undefined/);
});
