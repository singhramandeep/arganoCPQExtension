import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Writes `content` to `targetPath` unless it already matches. Returns whether it wrote; throws when the write fails. */
export function writeFileIfChanged(targetPath: string, content: string): boolean {
  let existing: string | null = null;
  try {
    existing = readFileSync(targetPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (existing === content) return false;
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, content, "utf8");
  return true;
}
