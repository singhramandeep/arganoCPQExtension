import type { CatalogEntry } from "./parse.ts";

/** Typos in Oracle's function index (left: as published, right: corrected). Listed in docs/catalog-corrections.md. */
export const INDEX_NAME_FIXES: Readonly<Record<string, string>> = {
  "asín": "asin",
  "getsystemattrvaIues": "getsystemattrvalues",
};

/**
 * The detail pages sometimes use a different name from the index. The index name is canonical
 * (getconfigbom is also what real scripts call); the page spelling is only used to find the block.
 */
export const PAGE_NAME_ALIASES: Readonly<Record<string, string>> = {
  getconfigurationbom: "getconfigbom",
  getarraystr: "getarrayattrstring",
};

/** Descriptions that are wrong in the published index/detail pages, keyed by function name. */
export const DESCRIPTION_FIXES: Readonly<Record<string, string>> = {
  startswith: "Checks whether a string starts with a particular sub-string.",
  endswith: "Checks whether a string ends with a particular sub-string.",
  upper: "Converts all characters in the text into all uppercase letters.",
};

export function fixIndexName(name: string): string {
  return INDEX_NAME_FIXES[name] ?? name;
}

export function applyCorrections(entry: CatalogEntry): CatalogEntry {
  const fixedDescription = DESCRIPTION_FIXES[entry.name];
  return fixedDescription === undefined ? entry : { ...entry, description: fixedDescription };
}
