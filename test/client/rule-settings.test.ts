import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRuleSettingsFor } from "../../src/client/rule-settings.ts";

test("reads .bmlrules.json from the workspace down to the script's folder, nearest winning", () => {
  const ws = mkdtempSync(join(tmpdir(), "bmlrules-"));
  const env = join(ws, "acme", "dev");
  mkdirSync(join(env, "util"), { recursive: true });
  writeFileSync(join(ws, ".bmlrules.json"), '{ "rules": { "print-statement": "off", "bmql-in-loop": "off" } }');
  writeFileSync(join(env, ".bmlrules.json"), '{ "rules": { "print-statement": "error" } }');
  const errors: string[] = [];
  const rules = loadRuleSettingsFor(join(env, "util", "x.bml"), ws, (path) => errors.push(path));
  assert.deepEqual(rules, { "print-statement": "error", "bmql-in-loop": "off" });
  assert.deepEqual(errors, []);
});

test("reports a malformed .bmlrules.json and ignores it", () => {
  const ws = mkdtempSync(join(tmpdir(), "bmlrules-"));
  writeFileSync(join(ws, ".bmlrules.json"), "{ not json");
  const errors: string[] = [];
  assert.deepEqual(loadRuleSettingsFor(join(ws, "x.bml"), ws, (path) => errors.push(path)), {});
  assert.deepEqual(errors, [join(ws, ".bmlrules.json")]);
});
