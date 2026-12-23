// Analyzes downloaded BML scripts against fetched commerce attributes and renders common-variables.md.

import { setupStepTitle } from "./environment-setup.ts";
import { environmentSystemAttributes, splitAttributes } from "./attribute-lists.ts";
import type { NamedAttribute } from "./attribute-lists.ts";
import type { ProcessAttributesFile } from "./attributes.ts";
import type { SystemAttribute } from "./system-attributes.ts";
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

/** Reads `User Description` values from an existing `common-variables.md` or `system-attributes.md` so re-runs never overwrite them. */
export function parseExistingUserDescriptions(markdown: string): Map<string, string> {
  const map = new Map<string, string>();
  let section: "header" | "line" | "system" | null = null;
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
    if (/^##\s+System\b/i.test(line)) {
      section = "system";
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
  attributes: readonly NamedAttribute[],
  counts: ReadonlyMap<string, number>,
  section: "header" | "line" | "system",
  preserved: ReadonlyMap<string, string>,
  includeUnused = false,
): VariableUsageRow[] {
  const rows: VariableUsageRow[] = [];
  for (const { attribute: attr, dataName } of attributes) {
    const usedIn = counts.get(attr.variableName) ?? 0;
    if (usedIn === 0 && !includeUnused) continue;
    const fallback = attr.description.trim() !== "" ? attr.description : attr.label;
    rows.push({
      variableName: attr.variableName,
      label: attr.label,
      type: attr.type ?? "",
      description: attr.description,
      userDescription: preserved.get(`${section}:${attr.variableName}`) ?? preserved.get(`${section}:${dataName ?? attr.variableName}`) ?? fallback,
      usedIn,
    });
  }
  return rows.sort((a, b) => b.usedIn - a.usedIn || a.variableName.localeCompare(b.variableName));
}

function namesUsedBy(script: ScriptInput): Set<string> {
  return new Set([...(script.bml === undefined ? [] : extractIdentifiersFromBml(script.bml)), ...(script.meta === undefined ? [] : extractAttributesFromMeta(script.meta))]);
}

function countUses(scripts: readonly ScriptInput[], names: ReadonlySet<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const script of scripts) for (const name of namesUsedBy(script)) if (names.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

/** Every System attribute of the environment, most used first, for system-attributes.md. `files` are its attributes.json files. */
export function analyzeSystemAttributes(
  scripts: readonly ScriptInput[],
  system: readonly SystemAttribute[],
  existingMarkdown: string | null,
  files: readonly ProcessAttributesFile[] = [],
): VariableUsageRow[] {
  const attributes = environmentSystemAttributes(system, files);
  const preserved = existingMarkdown === null ? new Map<string, string>() : parseExistingUserDescriptions(existingMarkdown);
  const counts = countUses(scripts, new Set(attributes.map((a) => a.variableName)));
  return buildRows(attributes.map((attribute) => ({ attribute })), counts, "system", preserved, true);
}

export function renderSystemAttributesMarkdown(rows: readonly VariableUsageRow[]): string {
  return [
    "# System Attributes",
    "",
    `Every system attribute of this environment, from **${setupStepTitle("fetchSystemAttributes")}** in **BML: Manage Customer Environments**.`,
    "Only these names (and `_system_*`) go in `systemAttributes` of a `-meta.json` file. **BML: Analyze Code** updates the **Used In** counts.",
    "Edit the **User Description** column freely: it is kept when this file is written again.",
    "",
    "## System Attributes",
    "",
    renderTable(rows),
  ].join("\n");
}

export function analyzeEnvironmentVariables(
  scripts: readonly ScriptInput[],
  processAttrs: ProcessAttributesFile,
  existingMarkdown: string | null,
  systemAttributes?: readonly SystemAttribute[] | null,
): AnalysisResult {
  const { header, line } = splitAttributes(processAttrs, systemAttributes);
  const headerCounts = countUses(scripts, new Set(header.map((a) => a.attribute.variableName)));
  const lineCounts = countUses(scripts, new Set(line.map((a) => a.attribute.variableName)));

  const preserved = existingMarkdown === null ? new Map<string, string>() : parseExistingUserDescriptions(existingMarkdown);
  return {
    processVarName: processAttrs.processVarName,
    transactionVarName: processAttrs.transactionVarName,
    transactionLineVarName: processAttrs.transactionLineVarName,
    header: buildRows(header, headerCounts, "header", preserved),
    line: buildRows(line, lineCounts, "line", preserved),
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
