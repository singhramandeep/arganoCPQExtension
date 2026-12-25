// Lookups behind the #bmlAttribute, #bmlLibraries and #bmlDataTable AI tools (CAPABILITIES.md A5).
// They answer "which exact name do I use?" from the generated metadata, so agents stop guessing names or paths.
// Pure functions: the client reads the files and passes their text in.

import { splitAttributes } from "./attribute-lists.ts";
import type { AttributeListName, NamedAttribute } from "./attribute-lists.ts";
import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import type { ProcessAttributesFile } from "./attributes.ts";
import type { DataTablesFile } from "./data-tables.ts";
import { isLargeTable } from "./index-rules.ts";
import type { ScriptMeta } from "./meta.ts";
import type { SystemAttribute } from "./system-attributes.ts";

const MAX_RESULTS = 10;
const MAX_MENU_VALUES = 25;
const STOP_WORDS = new Set(["a", "an", "the", "of", "to", "for", "and", "or", "in", "on", "at", "is", "by", "with", "from", "that", "this", "attribute", "attributes", "field", "value", "level", "t", "l", "c"]);

/** Lower-case words of an identifier or sentence: `netPrice_l` gives `net`, `price`. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== "" && !STOP_WORDS.has(w));
}

/** Scores how well `query` words match fields, strongest field first. 0 means no match. */
function score(queryWords: readonly string[], fields: readonly (readonly string[])[], weights: readonly number[]): number {
  let total = 0;
  for (const q of queryWords) {
    let best = 0;
    fields.forEach((words, i) => {
      for (const w of words) {
        const hit = w === q ? 1 : q.length >= 4 && w.length >= 4 && (w.startsWith(q) || q.startsWith(w)) ? 0.5 : 0;
        best = Math.max(best, hit * weights[i]);
      }
    });
    total += best;
  }
  return total;
}

function splitCells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

const isSeparatorRow = (row: string): boolean => /^\|[\s\-:|]+\|$/.test(row.trim());

// ---------- attributes ----------

export type AttributeLevel = "header" | "line" | "system";

export interface CommonVariableUsage {
  level: AttributeLevel;
  usedIn: number;
  userDescription: string;
}

/** Reads `common-variables.md` or `system-attributes.md`: usage count and User Description per variable name. */
export function parseCommonVariables(markdown: string): Map<string, CommonVariableUsage> {
  const result = new Map<string, CommonVariableUsage>();
  let level: AttributeLevel | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^##\s+Header\b/i.test(line)) level = "header";
    else if (/^##\s+Line\b/i.test(line)) level = "line";
    else if (/^##\s+System\b/i.test(line)) level = "system";
    if (level === null || !line.startsWith("|") || isSeparatorRow(line)) continue;
    const cells = splitCells(line);
    if (cells.length < 6) continue;
    const name = cells[0].replace(/^`|`$/g, "");
    if (name === "" || name.toLowerCase() === "variable name") continue;
    const usedIn = Number.parseInt(cells[cells.length - 1], 10);
    result.set(`${level}:${name}`, { level, usedIn: Number.isFinite(usedIn) ? usedIn : 0, userDescription: cells[4] });
  }
  return result;
}

export interface AttributeMatch {
  /** The name to write in BML and in `-meta.json`. */
  variableName: string;
  level: AttributeLevel;
  /** The `-meta.json` list the attribute goes in; null until the system attributes are fetched. */
  metaList: AttributeListName | null;
  /** The name in attributes.json, used in return strings, when it differs from `variableName`. */
  returnStringName?: string;
  label: string;
  type: string | null;
  usageType: string | null;
  description: string;
  userDescription?: string;
  usedIn: number;
  menuValues?: string[];
}

/**
 * Finds commerce attributes for a business term ("fixture string", "net price") or an exact variable name.
 * Exact name matches come first, then the best word matches, then the most used. System attributes are always searched,
 * so a wrong `level` cannot hide one.
 */
export function searchAttributes(
  attributes: ProcessAttributesFile,
  usage: ReadonlyMap<string, CommonVariableUsage>,
  query: string,
  level?: "header" | "line",
  systemAttributes?: readonly SystemAttribute[] | null,
): AttributeMatch[] {
  const queryWords = wordsOf(query);
  const exact = query.trim().toLowerCase();
  const candidates: { match: AttributeMatch; rank: number }[] = [];
  const consider = ({ attribute: attr, dataName, unclassified }: NamedAttribute, lvl: AttributeLevel, metaList: AttributeListName): void => {
    if (level !== undefined && lvl !== "system" && level !== lvl) return;
    const use = usage.get(`${lvl}:${attr.variableName}`);
    const isExact = attr.variableName.toLowerCase() === exact || dataName?.toLowerCase() === exact;
    const rank = isExact
      ? 1000
      : score(queryWords, [wordsOf(dataName ?? attr.variableName), wordsOf(attr.label), wordsOf(`${attr.description} ${use?.userDescription ?? ""}`)], [3, 2.5, 1]);
    if (rank <= 0) return;
    candidates.push({
      rank,
      match: {
        variableName: attr.variableName,
        level: lvl,
        metaList: unclassified ? null : metaList,
        ...(dataName !== undefined && !LINE_ONLY_ATTRIBUTES.has(dataName) ? { returnStringName: dataName } : {}),
        label: attr.label,
        type: attr.type,
        usageType: attr.usageType,
        description: attr.description,
        ...(use !== undefined && use.userDescription !== "" && use.userDescription !== attr.description ? { userDescription: use.userDescription } : {}),
        usedIn: use?.usedIn ?? 0,
        ...(attr.menuItems !== undefined && attr.menuItems.length > 0
          ? { menuValues: attr.menuItems.slice(0, MAX_MENU_VALUES).map((m) => (m.displayText === m.value ? m.value : `${m.value} (${m.displayText})`)) }
          : {}),
      },
    });
  };
  const { header, line, system } = splitAttributes(attributes, systemAttributes);
  for (const attr of header) consider(attr, "header", "mainDocAttributes");
  for (const attr of line) consider(attr, "line", "subDocAttributes");
  for (const attribute of system) consider({ attribute }, "system", "systemAttributes");
  return candidates
    .sort((a, b) => b.rank - a.rank || b.match.usedIn - a.match.usedIn || a.match.variableName.localeCompare(b.match.variableName))
    .slice(0, MAX_RESULTS)
    .map((c) => c.match);
}

// ---------- libraries ----------

export interface LibraryRow {
  kind: "util" | "commerce";
  process?: string;
  variableName: string;
  /** Path of the .bml, relative to the `metadata/` folder. */
  relPath: string;
  summary: string;
  userNotes: string;
}

/** Reads the library rows of `library-directory.md`. */
export function parseLibraryDirectory(markdown: string): LibraryRow[] {
  const rows: LibraryRow[] = [];
  let kind: "util" | "commerce" | null = null;
  let process: string | undefined;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "## Util Libraries") {
      kind = "util";
      process = undefined;
      continue;
    }
    const commerce = /^## Commerce Libraries \((.+)\)$/.exec(line);
    if (commerce !== null) {
      kind = "commerce";
      process = commerce[1].trim();
      continue;
    }
    if (line.startsWith("## ")) kind = null;
    if (kind === null || !line.startsWith("|") || isSeparatorRow(line)) continue;
    const cells = splitCells(line);
    const link = /^\[([^\]]+)\]\(([^)]+)\)/.exec(cells[0] ?? "");
    if (link === null || cells.length < 4) continue;
    rows.push({
      kind,
      ...(process !== undefined ? { process } : {}),
      variableName: link[1].replace(/^`|`$/g, ""),
      relPath: link[2],
      summary: cells[1],
      userNotes: cells[cells.length - 1].replace(/\s*<!--.*?-->\s*$/, ""),
    });
  }
  return rows;
}

/** Finds libraries by name or by what they do. An exact name comes first. */
export function searchLibraries(rows: readonly LibraryRow[], query: string, kind?: "util" | "commerce"): LibraryRow[] {
  const queryWords = wordsOf(query);
  const exact = query.trim().toLowerCase().replace(/^(util|commerce)\./, "");
  return rows
    .filter((row) => kind === undefined || row.kind === kind)
    .map((row) => ({
      row,
      rank: row.variableName.toLowerCase() === exact ? 1000 : score(queryWords, [wordsOf(row.variableName), wordsOf(`${row.summary} ${row.userNotes}`)], [3, 1]),
    }))
    .filter((r) => r.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, MAX_RESULTS)
    .map((r) => r.row);
}

/** `String util.name(String a, Integer b)` from a script's `-meta.json`. */
export function librarySignature(kind: "util" | "commerce", meta: Pick<ScriptMeta, "variableName" | "returnType" | "parameters">): string {
  const params = meta.parameters.map((p) => `${p.type} ${p.name}`).join(", ");
  return `${meta.returnType} ${kind}.${meta.variableName}(${params})`;
}

// ---------- data tables ----------

export interface DataTableMatch {
  name: string;
  description: string;
  folder: string | null;
  isLive: boolean;
  /** How many records CPQ counted, never the records themselves. */
  records: number | "not known";
  recordsCountedAt?: string;
  largeTable?: true;
  columns: { name: string; type: string; key?: true; index?: true; description?: string }[];
}

/** Exact table name gives that table; otherwise tables whose name, description or columns match the words. */
export function searchDataTables(file: DataTablesFile, query: string): DataTableMatch[] {
  const exact = query.trim().toLowerCase();
  const queryWords = wordsOf(query);
  const toMatch = (t: DataTablesFile["tables"][number]): DataTableMatch => ({
    name: t.name,
    description: t.description,
    folder: t.folder,
    isLive: t.isLive,
    records: t.rowCount ?? "not known",
    ...(t.rowCount !== undefined && t.rowCountAt !== undefined ? { recordsCountedAt: t.rowCountAt } : {}),
    ...(isLargeTable(t.rowCount) ? { largeTable: true as const } : {}),
    columns: t.columns.map((c) => ({ name: c.name, type: c.type, ...(c.key ? { key: true as const } : {}), ...(c.index ? { index: true as const } : {}), ...(c.description !== "" ? { description: c.description } : {}) })),
  });
  const named = file.tables.find((t) => t.name.toLowerCase() === exact);
  if (named !== undefined) return [toMatch(named)];
  return file.tables
    .map((t) => ({ t, rank: score(queryWords, [wordsOf(t.name), wordsOf(t.description), wordsOf(t.columns.map((c) => c.name).join(" "))], [3, 1.5, 1]) }))
    .filter((r) => r.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map((r) => toMatch(r.t));
}
