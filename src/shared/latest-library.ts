// "Get Latest from CPQ": which files of a full download belong to one Util library, and whether they replace the local ones.
// Oracle also has an endpoint for one library, but its answer is not the Meta file of a download (TODO #37), so this reads the download.

import { normalizePath } from "./pathing.ts";

export interface LibraryText {
  bml: string;
  /** Null when there is no Meta file. */
  meta: string | null;
}

export interface DownloadedLibrary<T> extends LibraryText {
  /** Every file in the library's folder. */
  files: T[];
}

/** `latest`: nothing to do. `replace`: only CPQ changed. `ask`: the local version has changes that CPQ does not have. */
export type LatestDecision = "latest" | "replace" | "ask";

/** The library at `relativeBml` (`developerTools/bmlLibrary/<name>/<name>.bml`) in a download; null when CPQ no longer has it. */
export function libraryInDownload<T extends { path: string; data: Uint8Array }>(entries: readonly T[], relativeBml: string): DownloadedLibrary<T> | null {
  const key = (path: string): string => normalizePath(path).toLowerCase();
  const bmlKey = key(relativeBml);
  const folder = bmlKey.slice(0, bmlKey.lastIndexOf("/") + 1);
  const files = entries.filter((entry) => key(entry.path).startsWith(folder));
  const text = (path: string): string | null => {
    const found = files.find((entry) => key(entry.path) === path);
    return found === undefined ? null : new TextDecoder().decode(found.data);
  };
  const bml = text(bmlKey);
  return bml === null ? null : { bml, meta: text(bmlKey.replace(/\.bml$/, "-meta.json")), files };
}

/** Line endings do not count: a download can have other ones than an edited file. */
export function sameText(a: string, b: string): boolean {
  return a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
}

/** What is different, for the comparison: the code first. A download without a Meta file leaves the local one alone. */
export function differentPart(local: LibraryText, cpq: LibraryText): "code" | "meta" | null {
  if (!sameText(local.bml, cpq.bml)) return "code";
  return cpq.meta === null || (local.meta !== null && sameText(local.meta, cpq.meta)) ? null : "meta";
}

export function latestDecision(local: LibraryText, cpq: LibraryText, hasLocalChanges: boolean): LatestDecision {
  if (differentPart(local, cpq) === null) return "latest";
  return hasLocalChanges ? "ask" : "replace";
}
