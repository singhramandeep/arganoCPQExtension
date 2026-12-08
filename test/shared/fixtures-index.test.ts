import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { missingLibraryFunctions, syncDerivedFields } from "../../src/shared/meta.ts";
import { libraryCalls } from "../../src/shared/analysis.ts";

const fixtureRoot = fileURLToPath(new URL("../fixtures/zip", import.meta.url));

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

function loadIndex(): WorkspaceIndex {
  const index = new WorkspaceIndex();
  for (const file of listFiles(fixtureRoot)) index.upsertFile(file, readFileSync(file, "utf8"));
  return index;
}

test("the redacted export loads as 57 scripts with valid meta files", () => {
  const entries = loadIndex().entries();
  assert.equal(entries.length, 57);
  assert.ok(entries.every((e) => e.hasCode && e.meta !== null), "every script has code and valid meta");
  assert.equal(entries.filter((e) => e.location.kind === "util").length, 43);
  assert.equal(entries.filter((e) => e.location.kind === "commerce").length, 14);
});

test("every library call in the export resolves inside the environment", () => {
  const index = loadIndex();
  const unresolved: string[] = [];
  for (const entry of index.entries()) {
    const parsed = index.parseOf(entry.codePath);
    for (const call of libraryCalls(parsed?.program ?? { kind: "Program", start: 0, end: 0, body: [] })) {
      if (index.resolve(entry.codePath, call.kind, call.name) === undefined) unresolved.push(`${entry.location.varName} -> ${call.kind}.${call.name}`);
    }
  }
  assert.deepEqual(unresolved, []);
});

test("real meta files declare every library the code calls (they may also declare extra, unused ones)", () => {
  const index = loadIndex();
  const undeclared: string[] = [];
  let extraDeclared = 0;
  for (const entry of index.entries()) {
    const parsed = index.parseOf(entry.codePath);
    if (parsed === undefined || entry.meta === null) continue;
    const derived = syncDerivedFields(entry.meta, parsed.program).libraryFunctions;
    const missing = missingLibraryFunctions(entry.meta, parsed.program);
    if (missing.length > 0) undeclared.push(`${entry.location.varName}: ${missing.join(",")}`);
    if (entry.meta.libraryFunctions.length > derived.length) extraDeclared++;
  }
  assert.deepEqual(undeclared, []);
  assert.ok(extraDeclared > 0, "the export contains scripts that declare more libraries than they call");
});
