// Which newly created files the editor should open. Pure so it can be tested without VS Code.

import { isBmlPath } from "./file-kinds.ts";

/** A bulk create (many files in one operation) must not flood the editor with tabs. */
const MAX_OPENED = 3;

/** The `.bml` scripts among `paths`, in order, at most three. `-meta.json` files stay closed. */
export function bmlFilesToOpen(paths: readonly string[]): string[] {
  return paths.filter(isBmlPath).slice(0, MAX_OPENED);
}
