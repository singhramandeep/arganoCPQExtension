// Decides whether a script is a Left-out file: excluded from the editor's checks by `leftOut` in a `.bmlrules.json`.
// The editor, the Pre-Publish Check and the AI diagnostics tool all ask this module.

import { normalizePath } from "./pathing.ts";

/** The `leftOut` list of one rules file. */
export interface LeftOutList {
  /** The folder that holds the rules file. */
  folder: string;
  /** Paths relative to `folder`, with `/` between folders. One that ends in `/` covers everything below that folder. */
  leftOut: readonly string[];
}

const comparable = (path: string): string => normalizePath(path).toLowerCase();

/** The lists are added together: one matching entry in any of them is enough. Letter case does not matter and there are no wildcards. */
export function isLeftOut(path: string, lists: Iterable<LeftOutList>): boolean {
  const file = comparable(path);
  for (const { folder, leftOut } of lists) {
    const base = comparable(folder);
    for (const entry of leftOut) {
      const target = `${base}/${entry.toLowerCase()}`;
      if (entry.endsWith("/") ? file.startsWith(target) : file === target) return true;
    }
  }
  return false;
}
