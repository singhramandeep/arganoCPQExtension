import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../../src/shared/parser.ts";

// Acceptance gate: every real-world script must parse with zero syntax errors.

const root = new URL("../../", import.meta.url);

function listBml(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listBml(full) : full.endsWith(".bml") ? [full] : [];
  });
}

function problems(source: string): string[] {
  return parse(source).diagnostics.map((d) => `${d.code}@${d.start}: ${d.message}`);
}

test("all examples in resources/examples.json parse without syntax errors", () => {
  const data = JSON.parse(readFileSync(new URL("resources/examples.json", root), "utf8")) as { examples: { code: string }[] };
  assert.ok(data.examples.length >= 900, "examples corpus is unexpectedly small");
  const failures: string[] = [];
  data.examples.forEach((example, index) => {
    const found = problems(example.code);
    if (found.length > 0) failures.push(`example #${index}: ${found.slice(0, 3).join(" | ")}`);
  });
  assert.deepEqual(failures.slice(0, 10), [], `${failures.length} of ${data.examples.length} examples have problems`);
});

test("all redacted zip fixtures parse without syntax errors", () => {
  const files = listBml(new URL("test/fixtures/zip", root).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  assert.ok(files.length >= 50, `expected the 57 fixture scripts, found ${files.length}`);
  const failures: string[] = [];
  for (const file of files) {
    const found = problems(readFileSync(file, "utf8"));
    if (found.length > 0) failures.push(`${file}: ${found.slice(0, 3).join(" | ")}`);
  }
  assert.deepEqual(failures.slice(0, 10), [], `${failures.length} fixtures have problems`);
});
