import { test } from "node:test";
import assert from "node:assert/strict";
import { bmlFilesToOpen } from "../../src/shared/created-files.ts";

test("only .bml scripts are opened, in creation order", () => {
  assert.deepEqual(
    bmlFilesToOpen(["C:/env/a-meta.json", "C:/env/a.bml", "C:/env/readme.md", "C:/env/B.BML"]),
    ["C:/env/a.bml", "C:/env/B.BML"],
  );
});

test("a big batch of created files opens at most three editors", () => {
  const many = Array.from({ length: 50 }, (_, i) => `C:/env/s${i}.bml`);
  assert.equal(bmlFilesToOpen(many).length, 3);
});

test("nothing to open for no .bml files", () => {
  assert.deepEqual(bmlFilesToOpen([]), []);
  assert.deepEqual(bmlFilesToOpen(["C:/env/x-meta.json"]), []);
});
