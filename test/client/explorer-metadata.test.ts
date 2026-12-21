// Argano CPQ Explorer opens a library script through a dedicated command that always shows the Metadata panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (relative: string): string => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const tree = read("src/client/bml-tree-view.ts");
const panel = read("src/client/metadata-panel.ts");
const extension = read("src/client/extension.ts");
const manifest = JSON.parse(read("package.json"));

test("Explorer script rows use openExplorerScript, not bare vscode.open", () => {
  assert.match(tree, /command:\s*"argano\.bml\.openExplorerScript"/);
  assert.ok(!/command:\s*"vscode\.open"/.test(tree), "tree must not open scripts with vscode.open directly");
});

test("openExplorerScript is registered and contributed", () => {
  assert.match(panel, /"argano\.bml\.openExplorerScript"/);
  assert.ok(manifest.contributes.commands.some((c: { command: string }) => c.command === "argano.bml.openExplorerScript"));
});

test("the Metadata panel closes when its script tab closes without latching, and uses the latch helper", () => {
  assert.match(panel, /onDidCloseTextDocument/);
  assert.match(panel, /latchClosedByUserAfterDispose/);
  assert.match(panel, /closeIfTarget|closeProgrammatically|programmatic/);
});
