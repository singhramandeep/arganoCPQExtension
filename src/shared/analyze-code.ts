// Analyzes downloaded BML scripts against fetched commerce attributes and renders common-variables.md.

import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import type { ParsedAttribute, ProcessAttributesFile } from "./attributes.ts";
import { lex } from "./lexer.ts";

export interface ScriptInput {
  bml?: string;
  meta?: string;
}

export interface VariableUsageRow {
  variableName: string;
  label: string;
  type: string;
  description: string;
  userDescription: string;
  usedIn: number;
}

export interface AnalysisResult {
  processVarName: string;
  transactionVarName: string;
  transactionLineVarName: string;
  header: VariableUsageRow[];
  line: VariableUsageRow[];
}

export function extractIdentifiersFromBml(text: string): Set<string> {
  const names = new Set<string>();
  for (const token of lex(text).tokens) {
    if (token.kind === "ident") names.add(token.text);
  }
  return names;
}

export function extractAttributesFromMeta(metaText: string): Set<string> {
  const names = new Set<string>();
  try {
    const parsed = JSON.parse(metaText) as Record<string, unknown>;
    for (const key of ["attributes", "systemAttributes", "lineAttributes", "transactionAttributes"]) {
      const value = parsed[key];
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (typeof item === "string" && item.trim() !== "") names.add(item.trim());
      }
    }
  } catch {
    // Malformed meta files are skipped; diagnostics report them separately.
  }
  return names;
}

function unescapeCell(cell: string): string {
  return cell.trim().replace(/\\\|/g, "|");
}

function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

/** Reads `User Description` values from an existing `common-variables.md` so re-runs never overwrite them. */
export function parseExistingUserDescriptions(markdown: string): Map<string, string> {
  const map = new Map<string, string>();
  let section: "header" | "line" | null = null;
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^##\s+Header\b/i.test(line)) {
      section = "header";
      continue;
    }
    if (/^##\s+Line\b/i.test(line)) {
      section = "line";
      continue;
    }
    if (section === null || !line.startsWith("|") || /^\|[\s-:|]+\|$/.test(line)) continue;
    const cells = line.slice(1, line.endsWith("|") ? -1 : undefined).split(/(?<!\\)\|/);
    if (cells.length < 6) continue;
    const varName = unescapeCell(cells[0]).replace(/^`|`$/g, "");
    if (varName === "" || varName.toLowerCase() === "variable name") continue;
    const userDesc = unescapeCell(cells[4]);
    if (userDesc !== "") map.set(`${section}:${varName}`, userDesc);
  }
  return map;
}

function buildRows(
  attributes: readonly ParsedAttribute[],
  counts: ReadonlyMap<string, number>,
  section: "header" | "line",
  preserved: ReadonlyMap<string, string>,
): VariableUsageRow[] {
  const rows: VariableUsageRow[] = [];
  for (const attr of attributes) {
    const usedIn = counts.get(attr.variableName) ?? 0;
    if (usedIn === 0) continue;
    const fallback = attr.description.trim() !== "" ? attr.description : attr.label;
    rows.push({
      variableName: attr.variableName,
      label: attr.label,
      type: attr.type ?? "",
      description: attr.description,
      userDescription: preserved.get(`${section}:${attr.variableName}`) ?? fallback,
      usedIn,
    });
  }
  return rows.sort((a, b) => b.usedIn - a.usedIn || a.variableName.localeCompare(b.variableName));
}

export function analyzeEnvironmentVariables(
  scripts: readonly ScriptInput[],
  processAttrs: ProcessAttributesFile,
  existingMarkdown: string | null,
): AnalysisResult {
  const headerSet = new Set(processAttrs.transaction.map((a) => a.variableName).filter((n) => !LINE_ONLY_ATTRIBUTES.has(n)));
  const lineSet = new Set(processAttrs.transactionLine.map((a) => a.variableName));
  const headerCounts = new Map<string, number>();
  const lineCounts = new Map<string, number>();

  for (const script of scripts) {
    const names = new Set<string>();
    if (script.bml !== undefined) {
      for (const id of extractIdentifiersFromBml(script.bml)) names.add(id);
    }
    if (script.meta !== undefined) {
      for (const attr of extractAttributesFromMeta(script.meta)) names.add(attr);
    }
    for (const name of names) {
      if (headerSet.has(name)) headerCounts.set(name, (headerCounts.get(name) ?? 0) + 1);
      if (lineSet.has(name)) lineCounts.set(name, (lineCounts.get(name) ?? 0) + 1);
    }
  }

  const preserved = existingMarkdown === null ? new Map<string, string>() : parseExistingUserDescriptions(existingMarkdown);
  return {
    processVarName: processAttrs.processVarName,
    transactionVarName: processAttrs.transactionVarName,
    transactionLineVarName: processAttrs.transactionLineVarName,
    header: buildRows(processAttrs.transaction, headerCounts, "header", preserved),
    line: buildRows(processAttrs.transactionLine, lineCounts, "line", preserved),
  };
}

function renderTable(rows: readonly VariableUsageRow[]): string {
  if (rows.length === 0) return "_No matching variables found in downloaded BML scripts._\n";
  const header = "| Variable Name | Label | Type | Description | User Description | Used In |\n| --- | --- | --- | --- | --- | --- |";
  const lines = rows.map(
    (r) => `| \`${escapeCell(r.variableName)}\` | ${escapeCell(r.label)} | ${escapeCell(r.type)} | ${escapeCell(r.description)} | ${escapeCell(r.userDescription)} | ${r.usedIn} |`,
  );
  return `${header}\n${lines.join("\n")}\n`;
}

export function renderCommonVariablesMarkdown(result: AnalysisResult): string {
  return [
    `# Commonly Used BML Variables (${result.processVarName})`,
    "",
    "Generated by **BML: Analyze Code** from downloaded BML scripts and `attributes.json`.",
    "Edit the **User Description** column freely — re-running **BML: Analyze Code** preserves your custom descriptions.",
    "",
    `## Header (${result.transactionVarName}) Variables`,
    "",
    renderTable(result.header),
    `## Line (${result.transactionLineVarName}) Variables`,
    "",
    renderTable(result.line),
  ].join("\n");
}
