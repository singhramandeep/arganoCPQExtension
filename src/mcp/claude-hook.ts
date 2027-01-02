// Claude Code PreToolUse hook (dist/claude-hook.cjs): denies reading existing customer BML for names or patterns.
// Claude Code sends the tool call on stdin; a deny goes back as JSON on stdout. The rules are in claude-hook-policy.ts.
// On any error the hook allows the call: a broken hook must never stop Claude Code from working.

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { decide } from "../shared/claude-hook-policy.ts";
import type { HookInput } from "../shared/claude-hook-policy.ts";
import { ALL_CODE_FOLDER, DOCUMENT_FOLDER, OPEN_WORKSPACE_FOLDER, USERS_FOLDER } from "../shared/pathing.ts";

const CPQ_FOLDERS = new Set(["commerceanddocuments", "commercedocuments", "developertools", ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER]);

const DOCUMENT_FOLDERS = new Set([DOCUMENT_FOLDER]);
const USERS_FOLDERS = new Set([USERS_FOLDER]);

function subfolders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name);
  } catch {
    return [];
  }
}

/** The folders with one of these names in this folder, up to 4 levels down (<customer>/<env>/commerceAndDocuments). */
function* foldersBelow(names: ReadonlySet<string>, dir: string, depth = 0): Generator<string> {
  if (depth > 4) return;
  const [found, others] = [[] as string[], [] as string[]];
  for (const name of subfolders(dir)) (names.has(name.toLowerCase()) ? found : others).push(join(dir, name));
  yield* found;
  for (const other of others) yield* foldersBelow(names, other, depth + 1);
}

const holdsCustomerCode = (dir: string): boolean => foldersBelow(CPQ_FOLDERS, dir).next().done !== true;

/** Another folder can have the same name, such as one with notes about users. */
function holdsUsers(dir: string): boolean {
  for (const folder of foldersBelow(USERS_FOLDERS, dir)) {
    try {
      if (readdirSync(folder).some((name) => /\.json/i.test(name))) return true;
    } catch {
      // A folder that cannot be opened here cannot be read by the AI either.
    }
  }
  return false;
}

/** The developer documents in this folder, relative to it; also when the folder is the document folder or a process in it. */
function documentsBelow(dir: string): string[] {
  const inside = dir.toLowerCase().split(/[\\/]/).includes(DOCUMENT_FOLDER);
  const folders = inside ? [dir] : [...foldersBelow(DOCUMENT_FOLDERS, dir)];
  return folders.flatMap((folder) => [folder, ...subfolders(folder).map((name) => join(folder, name))]).flatMap((folder) => {
    try {
      return readdirSync(folder).filter((name) => /\.md$/i.test(name)).map((name) => relative(dir, join(folder, name)).replace(/\\/g, "/"));
    } catch {
      return [];
    }
  });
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
    const reason = decide(input, () => (lines ??= transcript(input)), holdsCustomerCode, documentsBelow, holdsUsers);
    if (reason !== null) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    }
  } catch {
    // allow
  }
  process.exit(0);
});
