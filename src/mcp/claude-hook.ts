// Claude Code PreToolUse hook (dist/claude-hook.cjs): denies reading existing customer BML for names or patterns.
// Claude Code sends the tool call on stdin; a deny goes back as JSON on stdout. The rules are in claude-hook-policy.ts.
// On any error the hook allows the call: a broken hook must never stop Claude Code from working.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decide } from "../shared/claude-hook-policy.ts";
import type { HookInput } from "../shared/claude-hook-policy.ts";

const CPQ_FOLDERS = new Set(["commerceanddocuments", "commercedocuments", "developertools"]);

const DOCUMENT_FOLDERS = new Set(["bml-developer-docs"]);

/** Is one of these folders in this folder, up to 4 levels down (<customer>/<env>/commerceAndDocuments)? */
function holdsFolder(names: ReadonlySet<string>, dir: string, depth = 0): boolean {
  if (depth > 4) return false;
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue;
    if (names.has(entry.name.toLowerCase())) return true;
  }
  return entries.some((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && holdsFolder(names, join(dir, e.name), depth + 1));
}

function transcript(input: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const key of ["transcript_path", "agent_transcript_path"]) {
    const path = input[key];
    if (typeof path !== "string" || path === "") continue;
    try {
      lines.push(...readFileSync(path, "utf8").split("\n"));
    } catch {
      // no transcript yet
    }
  }
  return lines;
}

const chunks: Buffer[] = [];
process.stdin.on("data", (c: Buffer) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString("utf8")) as HookInput & Record<string, unknown>;
    let lines: string[] | undefined;
    const reason = decide(input, () => (lines ??= transcript(input)), (dir) => holdsFolder(CPQ_FOLDERS, dir), (dir) => holdsFolder(DOCUMENT_FOLDERS, dir));
    if (reason !== null) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    }
  } catch {
    // allow
  }
  process.exit(0);
});
