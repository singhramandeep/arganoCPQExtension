// Guardrail: the extension must never make network calls for BML knowledge or diagnostics.
// Future CPQ server sync will live in an explicit, opt-in module and be allowlisted here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const FORBIDDEN = [/\bfetch\s*\(/, /\bnode:https?\b/, /\bhttps?\.request\b/, /\bhttps?\.get\b/, /\bXMLHttpRequest\b/, /\bnew\s+WebSocket\b/];
// The MCP stdio server and its bridge talk only to 127.0.0.1 (checked below).
const LOOPBACK_ONLY = ["src/mcp/stdio.ts", "src/client/mcp-bridge.ts"];
const ALLOWED = new Set(["src/client/cpq-api.ts", ...LOOPBACK_ONLY]);

function walkTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walkTs(full) : full.endsWith(".ts") ? [full] : [];
  });
}

test("src/ contains no network calls outside the allowlisted CPQ API client", () => {
  const hits: string[] = [];
  for (const file of walkTs(join(root, "src"))) {
    const rel = file.slice(root.length).replace(/\\/g, "/");
    if (ALLOWED.has(rel)) continue;
    const text = readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN) {
      if (pattern.test(text)) hits.push(`${file}: matches ${pattern}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("the MCP server and bridge use only 127.0.0.1", () => {
  for (const rel of LOOPBACK_ONLY) {
    const text = readFileSync(join(root, rel), "utf8");
    assert.match(text, /"127\.0\.0\.1"/, rel);
    assert.doesNotMatch(text, /https:|\bfetch\s*\(|0\.0\.0\.0|localhost/, rel);
  }
});
