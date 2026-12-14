import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileIfChanged } from "../../src/client/user-file.ts";

test("writeFileIfChanged writes new content, skips identical content, and throws when it cannot write", () => {
  const dir = mkdtempSync(join(tmpdir(), "argano-user-file-"));
  try {
    const target = join(dir, "skills", "argano-bml", "SKILL.md");
    assert.equal(writeFileIfChanged(target, "v1"), true);
    assert.equal(readFileSync(target, "utf8"), "v1");
    assert.equal(writeFileIfChanged(target, "v1"), false);
    assert.equal(writeFileIfChanged(target, "v2"), true);

    const blocker = join(dir, "not-a-folder");
    writeFileSync(blocker, "file");
    assert.throws(() => writeFileIfChanged(join(blocker, "SKILL.md"), "x"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
