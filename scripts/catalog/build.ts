// Build-time tool: downloads Oracle's BML function pages (cached under scripts/catalog/cache,
// which is git-ignored), merges in what CPQ's function API adds (api-merge.ts) and writes resources/catalog.json.
// Run with: node --use-system-ca scripts/catalog/build.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeName, parseCategoryPage, parseIndexPage } from "./parse.ts";
import type { CatalogEntry, IndexRow } from "./parse.ts";
import { mergeAll } from "./api-merge.ts";
import type { ApiSyntax } from "./api-merge.ts";
import { applyCorrections, PAGE_NAME_ALIASES, fixIndexName } from "./corrections.ts";

const BASE_URL = "https://help-cxsales.oraclecloud.com/cpq/Content/BML/FunctionsScripts/";
const INDEX_PAGE = "BMLFunctionsList.htm";
const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(here, "cache");
const outFile = join(here, "..", "..", "resources", "catalog.json");
const SAFE_PAGE_NAME = /^[A-Za-z0-9_.-]+\.htm$/i;

export function safeCachePath(dir: string, page: string): string {
  if (!SAFE_PAGE_NAME.test(page) || page.includes("..")) {
    throw new Error(`Unsafe catalog page name: ${page}`);
  }
  const base = resolve(dir);
  const target = resolve(base, page);
  if (!target.startsWith(`${base}${sep}`)) {
    throw new Error(`Catalog page escapes cache directory: ${page}`);
  }
  return target;
}

async function loadPage(page: string): Promise<string> {
  const cached = safeCachePath(cacheDir, page);
  if (existsSync(cached)) return readFileSync(cached, "utf8").replace(/^\uFEFF/, "");
  const response = await fetch(BASE_URL + page);
  if (!response.ok) throw new Error(`Failed to download ${page}: HTTP ${response.status}`);
  const text = await response.text();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cached, text, "utf8");
  return text;
}

interface NamedRow extends IndexRow {
  canonical: string;
  variant: string | null;
}

function toNamedRow(row: IndexRow): NamedRow {
  const fixed = fixIndexName(row.name);
  const variant = /\(([^)]*)\)\s*$/.exec(fixed)?.[1] ?? null;
  const canonical = fixed.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return { ...row, canonical, variant };
}

function knownNamesFor(rows: NamedRow[]): Map<string, string> {
  const known = new Map<string, string>();
  for (const row of rows) known.set(normalizeName(row.canonical), row.canonical);
  for (const [pageName, canonical] of Object.entries(PAGE_NAME_ALIASES)) {
    if (known.has(normalizeName(canonical))) known.set(normalizeName(pageName), canonical);
  }
  return known;
}

function fallbackEntry(row: NamedRow): CatalogEntry {
  return {
    name: row.canonical,
    category: row.category,
    sourceUrl: `${BASE_URL}${row.page}`,
    description: row.description,
    syntaxes: [],
    parameters: [],
    returnType: null,
    remarks: [],
    examples: [],
    hasImageExamples: false,
  };
}

async function main(): Promise<void> {
  const rows = parseIndexPage(await loadPage(INDEX_PAGE))
    .filter((r) => r.page !== "")
    .map(toNamedRow);
  const pages = [...new Set(rows.map((r) => r.page))];
  const known = knownNamesFor(rows);
  const byPage = new Map<string, CatalogEntry[]>();
  for (const page of pages) {
    const pageRows = rows.filter((r) => r.page === page);
    byPage.set(page, parseCategoryPage(await loadPage(page), pageRows[0].category, BASE_URL + page, known));
  }
  const allDetails = [...byPage.values()].flat();

  const entries: CatalogEntry[] = [];
  const missingDetail: string[] = [];
  const seen = new Map<string, CatalogEntry>();
  for (const row of rows) {
    const key = `${row.page}|${row.canonical}|${row.variant ?? ""}`;
    const duplicate = seen.get(key);
    if (duplicate !== undefined) {
      if (row.description !== "" && !duplicate.remarks.includes(row.description)) duplicate.remarks.push(row.description);
      continue;
    }
    // Some functions are listed under one category but documented on another page (e.g. makeurlparam).
    const detail =
      (byPage.get(row.page) ?? []).find((e) => e.name === row.canonical) ?? allDetails.find((e) => e.name === row.canonical);
    if (detail === undefined) missingDetail.push(row.name);
    const base = detail ?? fallbackEntry(row);
    const entry: CatalogEntry = { ...base, category: row.category, description: base.description || row.description };
    if (row.variant !== null) entry.variant = row.variant;
    seen.set(key, entry);
    entries.push(entry);
  }

  const api = JSON.parse(readFileSync(join(here, "api-syntax.json"), "utf8")) as ApiSyntax;
  const corrected = mergeAll(entries.map(applyCorrections), api);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    JSON.stringify(
      {
        version: 1,
        source: BASE_URL + INDEX_PAGE,
        attribution: "Function documentation (c) Oracle and/or its affiliates. Internal use only.",
        functions: corrected,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`catalog: wrote ${corrected.length} entries to ${outFile}`);
  if (missingDetail.length > 0) console.warn(`catalog: no detail block for: ${missingDetail.join(", ")}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("catalog build failed:", error);
    process.exitCode = 1;
  });
}
