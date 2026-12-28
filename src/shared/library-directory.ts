// Pure helpers for building, parsing, and querying an environment's Library directory (library-directory.md).

import { createHash } from "node:crypto";
import type { ScriptMeta } from "./meta.ts";
import type { ScriptKind } from "./pathing.ts";

export interface LibraryLink {
  label: string;
  relPath: string;
}

export interface LibraryDirectoryEntry {
  kind: ScriptKind;
  process?: string;
  variableName: string;
  relPath: string;
  summary: string;
  loc: number;
  calledBy: readonly LibraryLink[];
  calls: readonly LibraryLink[];
  effects: readonly string[];
  userNotes: string;
  hash: string;
}

export interface ExistingDirectoryEntry {
  summary: string;
  userNotes: string;
  hash: string;
}

const MAX_SUMMARY_WORDS = 50;
const MAX_INLINE_LINKS = 5;
const [AI_HASH, STATIC_HASH, OLD_HASH] = ["v3a", "v3s", "v2"];
const HASH_TAG_RE = /\s*<!--\s*h:([a-z0-9:]+)\s*-->\s*$/i;

export function directoryKey(kind: ScriptKind, variableName: string, process?: string): string {
  return kind === "commerce" ? `commerce.${process ?? ""}.${variableName}` : `util.${variableName}`;
}

export function countLines(bmlText: string): number {
  if (!bmlText) return 0;
  return bmlText.split(/\r?\n/).length;
}

export function detectCallsAndEffects(bmlText: string): { effects: string[]; calls: { kind: ScriptKind; name: string }[] } {
  const effects: string[] = [];
  if (/\bbmql\s*\(/i.test(bmlText)) effects.push("bmql");
  if (/\burldata\s*\(/i.test(bmlText)) effects.push("urldata");

  const calls: { kind: ScriptKind; name: string }[] = [];
  const seen = new Set<string>();
  for (const match of bmlText.matchAll(/\b(util|commerce)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/gi)) {
    const kind = match[1].toLowerCase() as ScriptKind;
    const name = match[2];
    const key = `${kind}.${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      calls.push({ kind, name });
    }
  }
  return { effects, calls };
}

export function normalizeSummary(text: string): string {
  const cleaned = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const words = cleaned.split(" ");
  if (words.length <= MAX_SUMMARY_WORDS) return cleaned;
  return `${words.slice(0, MAX_SUMMARY_WORDS).join(" ")}...`;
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

const digestOf = (...texts: string[]): string => createHash("sha256").update(texts.join("\0")).digest("hex").slice(0, 16);

export interface SummaryInputs {
  bmlText: string;
  metaText: string;
  meta: Pick<ScriptMeta, "description" | "name"> | null;
}

/** What a summary was made from. Only the code, name and description count: a model gets nothing else of the Meta file. */
export function hashScriptInputs({ bmlText, meta }: Pick<SummaryInputs, "bmlText" | "meta">, isFromAi: boolean): string {
  return `${isFromAi ? AI_HASH : STATIC_HASH}:${digestOf(bmlText.replace(/\r\n/g, "\n"), meta?.name.trim() ?? "", meta?.description.trim() ?? "")}`;
}

/** Why a library would go to a model: `changed` since its summary was made, or `missing` a summary by a model. */
export type SummaryState = "current" | "changed" | "missing";

export function summaryStateOf(previous: ExistingDirectoryEntry | undefined, script: SummaryInputs, fallback: string): SummaryState {
  if (previous === undefined || previous.summary === "") return "missing";
  if (previous.hash === hashScriptInputs(script, true)) return "current";
  if (previous.hash === hashScriptInputs(script, false)) return "missing";
  // Until 0.1.123 the whole Meta file counted, and nothing said whether a model wrote the summary.
  if (previous.hash === `${OLD_HASH}:${digestOf(script.bmlText, script.metaText)}`) return previous.summary === fallback ? "missing" : "current";
  return "changed";
}

export function formatLinkList(links: readonly LibraryLink[], maxLinks = MAX_INLINE_LINKS): string {
  if (links.length === 0) return "0";
  const shown = links.slice(0, maxLinks).map((l) => `[${escapeCell(l.label)}](${l.relPath})`);
  const extra = links.length > maxLinks ? ` +${links.length - maxLinks} more` : "";
  return `${links.length}: ${shown.join(", ")}${extra}`;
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

function extractVarNameFromCell(cell: string): string | null {
  const linkMatch = cell.trim().match(/^\[([A-Za-z_][A-Za-z0-9_]*)\]\(/);
  if (linkMatch) return linkMatch[1];
  const legacyMatch = cell.replace(/`/g, "").trim().match(/^(?:util|commerce)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/i);
  return legacyMatch ? legacyMatch[1] : null;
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
    if (!sectionKind || !trimmed.startsWith("|") || trimmed.startsWith("| ---") || trimmed.startsWith("| Library") || trimmed.startsWith("| Signature")) continue;
    const cells = splitRowCells(trimmed);
    if (cells.length < 4) continue;
    const varName = extractVarNameFromCell(cells[0]);
    if (!varName) continue;
    const summary = unescapeCell(cells[1]);
    const rawNotes = cells[cells.length - 1];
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

function renderCallsCell(calls: readonly LibraryLink[], effects: readonly string[]): string {
  const parts: string[] = [];
  if (calls.length > 0) parts.push(formatLinkList(calls));
  if (effects.length > 0) parts.push(effects.map((e) => `\`${escapeCell(e)}\``).join(", "));
  return parts.length > 0 ? parts.join(" · ") : "0";
}

function renderTable(entries: readonly LibraryDirectoryEntry[]): string[] {
  const sorted = [...entries].sort((a, b) => b.calledBy.length - a.calledBy.length || a.variableName.localeCompare(b.variableName));
  const lines = [
    "| Library | Summary | LOC | Called By | Calls | User Notes |",
    "| --- | --- | ---: | --- | --- | --- |",
  ];
  for (const e of sorted) {
    const libCell = `[${escapeCell(e.variableName)}](${e.relPath})`;
    const calledByCell = formatLinkList(e.calledBy);
    const callsCell = renderCallsCell(e.calls, e.effects);
    const notes = escapeCell(e.userNotes);
    const hashTag = e.hash ? ` <!-- h:${e.hash} -->` : "";
    lines.push(`| ${libCell} | ${escapeCell(e.summary)} | ${e.loc} | ${calledByCell} | ${callsCell} | ${notes}${hashTag} |`);
  }
  return lines;
}

export function renderLibraryDirectory(entries: readonly LibraryDirectoryEntry[]): string {
  const lines: string[] = [
    "# Library Directory",
    "",
    "Sorted by usage (most-used first). Open `-meta.json` for parameter signatures; for built-in BML functions use `resources/catalog.json`.",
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

/** How library summaries may use a language model: ask each time, always use the remembered model, or never send code. */
export type LibrarySummaryMode = "ask" | "always" | "never";

export function librarySummaryMode(value: unknown): LibrarySummaryMode {
  return value === "always" || value === "never" ? value : "ask";
}

/** A chat model as VS Code's `vscode.lm` reports it. Any vendor works: Copilot, Claude or another extension's provider. */
export interface SummaryModelInfo {
  id: string;
  name: string;
  vendor: string;
  family?: string;
}

/** Puts the model the user chose last time first; keeps the order VS Code gave for the rest. */
export function orderSummaryModels<T extends SummaryModelInfo>(models: readonly T[], lastId: string | undefined): T[] {
  const last = models.find((m) => m.id === lastId);
  return last === undefined ? [...models] : [last, ...models.filter((m) => m !== last)];
}

/** The model used without asking in "always" mode: the remembered one when still installed, else the first. */
export function defaultSummaryModel<T extends SummaryModelInfo>(models: readonly T[], lastId: string | undefined): T | null {
  return orderSummaryModels(models, lastId)[0] ?? null;
}

/** Characters of each script sent to the model. */
export const SUMMARY_CODE_CHARS = 6000;

export type SummaryCounts = Record<SummaryState, number>;

export function summaryCountsText({ changed, missing, current }: SummaryCounts): string {
  return `${changed} changed, ${missing} without an AI summary, ${current} unchanged (not sent)`;
}

/** The consent text shown before any script leaves the machine. */
export function summaryConsentText(scriptCount: number, label: string, counts?: SummaryCounts): string {
  const scripts = scriptCount === 1 ? "1 library script" : `${scriptCount} library scripts`;
  return `Send ${scripts} from ${label} (up to ${SUMMARY_CODE_CHARS} characters each) to an AI model to write library summaries?${counts === undefined ? "" : ` ${summaryCountsText(counts)}`}`;
}
