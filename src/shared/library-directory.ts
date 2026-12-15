// Pure helpers for building, parsing, and querying an environment's Library directory (library-directory.md).

import { createHash } from "node:crypto";
import type { ScriptMeta } from "./meta.ts";
import type { ScriptKind } from "./pathing.ts";

export interface LibraryDirectoryEntry {
  kind: ScriptKind;
  process?: string;
  variableName: string;
  signature: string;
  summary: string;
  calls: readonly string[];
  userNotes: string;
  hash: string;
}

export interface ExistingDirectoryEntry {
  summary: string;
  userNotes: string;
  hash: string;
}

const MAX_SUMMARY_LEN = 160;
const HASH_TAG_RE = /\s*<!--\s*h:([a-f0-9]+)\s*-->\s*$/i;

export function directoryKey(kind: ScriptKind, variableName: string, process?: string): string {
  return kind === "commerce" ? `commerce.${process ?? ""}.${variableName}` : `util.${variableName}`;
}

export function buildLibrarySignature(kind: ScriptKind, meta: Pick<ScriptMeta, "variableName" | "parameters" | "returnType">): string {
  const prefix = kind === "commerce" ? "commerce" : "util";
  const params = meta.parameters.map((p) => `${p.name}: ${p.type}`).join(", ");
  const ret = meta.returnType || "String";
  return `${prefix}.${meta.variableName}(${params}) -> ${ret}`;
}

export function detectCallsAndEffects(bmlText: string): string[] {
  const effects: string[] = [];
  const seen = new Set<string>();
  const add = (tag: string): void => {
    if (!seen.has(tag)) {
      seen.add(tag);
      effects.push(tag);
    }
  };
  if (/\bbmql\s*\(/i.test(bmlText)) add("bmql");
  if (/\burldata\s*\(/i.test(bmlText)) add("urldata");
  for (const match of bmlText.matchAll(/\b(util|commerce)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/gi)) {
    add(`${match[1].toLowerCase()}.${match[2]}`);
  }
  return effects;
}

export function normalizeSummary(text: string): string {
  const cleaned = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= MAX_SUMMARY_LEN) return cleaned;
  return `${cleaned.slice(0, MAX_SUMMARY_LEN - 3).trimEnd()}...`;
}

function firstCommentLine(bmlText: string): string {
  const block = bmlText.match(/\/\*([\s\S]*?)\*\//);
  if (!block) return "";
  for (const raw of block[1].split(/\r?\n/)) {
    const line = raw.replace(/^\s*\*+\s?/, "").trim();
    if (!line || /^(Prompt History:|\[|\w+:\s*$)/i.test(line)) continue;
    return line;
  }
  return "";
}

export function staticSummaryForScript(meta: Pick<ScriptMeta, "description" | "name" | "variableName"> | null, bmlText: string): string {
  const desc = meta?.description?.trim();
  if (desc) return normalizeSummary(desc);
  const comment = firstCommentLine(bmlText);
  if (comment) return normalizeSummary(comment);
  return normalizeSummary(meta?.name?.trim() || meta?.variableName || "BML library script");
}

export function hashScriptInputs(bmlText: string, metaText: string): string {
  return createHash("sha256").update(bmlText).update("\0").update(metaText).digest("hex").slice(0, 16);
}

function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

function unescapeCell(cell: string): string {
  return cell.trim().replace(/\\\|/g, "|");
}

function splitRowCells(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return [];
  const inner = trimmed.slice(1, -1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "\\" && inner[i + 1] === "|") {
      current += "\\|";
      i++;
    } else if (inner[i] === "|") {
      cells.push(current);
      current = "";
    } else {
      current += inner[i];
    }
  }
  cells.push(current);
  return cells;
}

function extractVarNameFromSignature(sigCell: string): string | null {
  const match = sigCell.replace(/`/g, "").trim().match(/^(?:util|commerce)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/i);
  return match ? match[1] : null;
}

export function parseExistingDirectory(markdown: string): Map<string, ExistingDirectoryEntry> {
  const result = new Map<string, ExistingDirectoryEntry>();
  let sectionKind: ScriptKind | null = null;
  let sectionProcess: string | undefined;

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "## Util Libraries") {
      sectionKind = "util";
      sectionProcess = undefined;
      continue;
    }
    const commMatch = trimmed.match(/^## Commerce Libraries \((.+)\)$/);
    if (commMatch) {
      sectionKind = "commerce";
      sectionProcess = commMatch[1].trim();
      continue;
    }
    if (!sectionKind || !trimmed.startsWith("|") || trimmed.startsWith("| ---") || trimmed.startsWith("| Signature")) continue;
    const cells = splitRowCells(trimmed);
    if (cells.length < 4) continue;
    const varName = extractVarNameFromSignature(cells[0]);
    if (!varName) continue;
    const summary = unescapeCell(cells[1]);
    const rawNotes = cells[3];
    const hashMatch = rawNotes.match(HASH_TAG_RE);
    const hash = hashMatch ? hashMatch[1] : "";
    const userNotes = unescapeCell(rawNotes.replace(HASH_TAG_RE, ""));
    result.set(directoryKey(sectionKind, varName, sectionProcess), { summary, userNotes, hash });
  }
  return result;
}

export function lookupAiSummary(markdown: string, kind: ScriptKind, variableName: string, process?: string): string | null {
  const entry = parseExistingDirectory(markdown).get(directoryKey(kind, variableName, process));
  return entry && entry.summary ? entry.summary : null;
}

function renderTable(entries: readonly LibraryDirectoryEntry[]): string[] {
  const sorted = [...entries].sort((a, b) => a.variableName.localeCompare(b.variableName));
  const lines = [
    "| Signature | AI Summary | Calls / Effects | User Notes |",
    "| --- | --- | --- | --- |",
  ];
  for (const e of sorted) {
    const calls = e.calls.length > 0 ? e.calls.map((c) => `\`${escapeCell(c)}\``).join(", ") : "";
    const notes = escapeCell(e.userNotes);
    const hashTag = e.hash ? ` <!-- h:${e.hash} -->` : "";
    lines.push(`| \`${escapeCell(e.signature)}\` | ${escapeCell(e.summary)} | ${calls} | ${notes}${hashTag} |`);
  }
  return lines;
}

export function renderLibraryDirectory(entries: readonly LibraryDirectoryEntry[]): string {
  const lines: string[] = [
    "# Library Directory",
    "",
    "Reusable **Util libraries** and **Commerce libraries** in this environment. For built-in BML functions (~190), use the bundled function catalog (`resources/catalog.json` / `argano_bml_lookup_function`).",
    "",
    "Edit the **User Notes** column to add team guidance — it is preserved when this file is refreshed.",
    "",
  ];

  const utils = entries.filter((e) => e.kind === "util");
  if (utils.length > 0) {
    lines.push("## Util Libraries", "", ...renderTable(utils), "");
  }

  const byProcess = new Map<string, LibraryDirectoryEntry[]>();
  for (const e of entries) {
    if (e.kind !== "commerce") continue;
    const proc = e.process ?? "default";
    const list = byProcess.get(proc) ?? [];
    list.push(e);
    byProcess.set(proc, list);
  }
  for (const [proc, list] of [...byProcess.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`## Commerce Libraries (${proc})`, "", ...renderTable(list), "");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
