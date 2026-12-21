// Commerce/Util script rows: open without stealing the preview tab, and paint problem counts
// ourselves so they stay on every row (VS Code's built-in marker badge only follows the active file).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tree = readFileSync(new URL("../../src/client/bml-tree-view.ts", import.meta.url), "utf8");
const extension = readFileSync(new URL("../../src/client/extension.ts", import.meta.url), "utf8");

test("script tree items open with preview disabled so prior tabs stay open", () => {
  assert.match(tree, /command:\s*"vscode\.open"[\s\S]*?preview:\s*false/);
});

test("script tree items include a problem badge from diagnostics, refreshed when diagnostics change", () => {
  assert.match(tree, /withProblemBadge\(/);
  assert.match(tree, /problemBadgeCount\(/);
  assert.match(tree, /getDiagnostics\(/);
  assert.match(extension, /onDidChangeDiagnostics[\s\S]*?treeProvider\.refresh\(/);
});
