// Decides whether a script is a Left-out file: excluded from the editor's checks by `leftOut` in a `.bmlrules.json`.
// The editor, the Pre-Publish Check, the AI diagnostics tool and the commands that change the lists all ask this module.

import { normalizePath } from "./pathing.ts";

/** The `leftOut` list of one rules file. */
export interface LeftOutList {
  /** The folder that holds the rules file. */
  folder: string;
  /** Paths relative to `folder`, with `/` between folders. One that ends in `/` covers everything below that folder. */
  leftOut: readonly string[];
}

/** One entry of a `leftOut` list. */
export interface LeftOutEntry {
  /** The folder that holds the rules file. */
  folder: string;
  entry: string;
}

/** A script or folder to look up in the lists. */
export interface CheckedPath {
  path: string;
  isFolder: boolean;
}

const comparable = (path: string): string => normalizePath(path).toLowerCase();
const comparableTarget = ({ path, isFolder }: CheckedPath): string => `${comparable(path)}${isFolder ? "/" : ""}`;
const comparableEntry = ({ folder, entry }: LeftOutEntry): string => `${comparable(folder)}/${entry.toLowerCase()}`;

const entriesOf = (lists: Iterable<LeftOutList>): LeftOutEntry[] =>
  [...lists].flatMap(({ folder, leftOut }) => leftOut.map((entry) => ({ folder, entry })));

/** True when the entry names the target itself, not a folder above it. */
export function isEntryOf(target: CheckedPath, entry: LeftOutEntry): boolean {
  return comparableEntry(entry) === comparableTarget(target);
}

/**
 * The entries that leave the target out: its own and those of the folders above it. The lists are added together.
 * Letter case does not matter and there are no wildcards.
 */
export function coveringEntries(target: CheckedPath, lists: Iterable<LeftOutList>): LeftOutEntry[] {
  const path = comparableTarget(target);
  return entriesOf(lists).filter((e) => isEntryOf(target, e) || (e.entry.endsWith("/") && path.startsWith(comparableEntry(e))));
}

/** The entries for scripts and folders inside a folder; none for a script. */
export function entriesInside(target: CheckedPath, lists: Iterable<LeftOutList>): LeftOutEntry[] {
  if (!target.isFolder) return [];
  return entriesOf(lists).filter((e) => !isEntryOf(target, e) && comparableEntry(e).startsWith(comparableTarget(target)));
}

/** One matching entry in any of the lists is enough. */
export function isLeftOut(path: string, lists: Iterable<LeftOutList>): boolean {
  return coveringEntries({ path, isFolder: false }, lists).length > 0;
}
