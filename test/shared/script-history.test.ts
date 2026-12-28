import { test } from "node:test";
import assert from "node:assert/strict";
import { changeText, historyRow, scriptHistory } from "../../src/shared/script-history.ts";
import { isDocumentOf } from "../../src/shared/developer-document.ts";

const version = (at: string, bml = "a", meta: string | null = null) => ({ at, bml, meta });

test("all stored versions are one list, newest first, each with its own ID", () => {
  const list = scriptHistory({ fetched: version("2026-02-02T10:00:00Z"), replaced: [version("2026-02-03T10:00:00Z")], mine: [version("2026-02-01T10:00:00Z", "x"), version("2026-02-01T10:00:00Z", "y")] });
  assert.deepEqual(list.map((v) => v.origin), ["replaced", "fetched", "mine", "mine"]);
  assert.equal(new Set(list.map((v) => v.id)).size, 4, "also with the same time");
  assert.deepEqual(scriptHistory({ fetched: null, replaced: [], mine: [] }), []);
});

test("a row says what the file has now compared with the version, not looking at line ends", () => {
  const [stored] = scriptHistory({ fetched: version("2026-02-02T10:00:00Z", "a\r\nb\r\nc", "{}\r\n"), replaced: [], mine: [] });
  const same = historyRow(stored, { bml: "a\nb\nc", meta: "{}" });
  assert.deepEqual([changeText(same.change), same.metaDiffers, same.lines], ["Same code", false, 3]);
  const other = historyRow(stored, { bml: "a\nB\nc\nd", meta: null });
  assert.deepEqual([changeText(other.change), other.metaDiffers], ["+2 -1", true]);
});

test("a document belongs to the code that it quotes", () => {
  const code = "a = 1;\n\nreturn string(a);\n";
  const document = "# Developer document: x\n\n```bml\na = 1;\n```\n\nText\n\n```bml\nreturn string(a);\n```\n";
  assert.equal(isDocumentOf(document, code), true);
  assert.equal(isDocumentOf(document, code.replaceAll("\n", "\r\n")), true);
  assert.equal(isDocumentOf(document, code.replace("1", "2")), false);
});
