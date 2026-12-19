// Pure Data Tables Report builder + Markdown and PDF renderers.

import type { ParsedDataTable } from "./data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "./data-table-usage.ts";
import type { DataTableQueryMatch, DataTableUsageFile } from "./data-table-usage.ts";
import { buildStyledPdfDocument } from "./pdf-writer.ts";
import type { PdfBlock, Rgb } from "./pdf-writer.ts";

export interface ReportScriptHit {
  relativePath: string;
  label: string;
  queries: DataTableQueryMatch[];
}

export interface MissingIndexTableReport {
  tableName: string;
  rowCount: number | null;
  hasUndeployedChanges: boolean;
  missingColumns: string[];
  scriptCount: number;
  missingQueryCount: number;
  multiHit: boolean;
  scripts: ReportScriptHit[];
}

export interface SimpleTableReport {
  tableName: string;
  rowCount: number | null;
  hasUndeployedChanges: boolean;
}

export interface DataTablesReportModel {
  environment: string;
  authorName: string;
  generatedAt: string;
  summary: {
    totalTables: number;
    usedTables: number;
    unusedTables: number;
    missingIndexTables: number;
    undeployedTables: number;
  };
  missingIndexTables: MissingIndexTableReport[];
  unusedTables: SimpleTableReport[];
  undeployedTables: SimpleTableReport[];
}

export interface BuildReportInput {
  environment: string;
  authorName: string;
  generatedAt: string;
  tables: readonly ParsedDataTable[];
  usageFile: DataTableUsageFile | null;
}

function fmtRows(count: number | null): string {
  return count === null ? "—" : count.toLocaleString("en-US");
}

/** Builds a prioritized Data Tables report model from schema metadata and BMQL usage. */
export function buildDataTablesReport(input: BuildReportInput): DataTablesReportModel {
  const missingIndexTables: MissingIndexTableReport[] = [];
  const unusedTables: SimpleTableReport[] = [];
  const undeployedTables: SimpleTableReport[] = [];
  let usedTables = 0;

  for (const table of input.tables) {
    const rowCount = table.rowCount ?? null;
    const hasUndeployed = table.hasUndeployedChanges === true;
    if (hasUndeployed) undeployedTables.push({ tableName: table.name, rowCount, hasUndeployedChanges: true });

    const usage = lookupDataTableUsage(input.usageFile, table.name);
    if (usage === null || usage.scripts.length === 0) {
      unusedTables.push({ tableName: table.name, rowCount, hasUndeployedChanges: hasUndeployed });
      continue;
    }
    usedTables++;

    const missing = computeMissingIndexes(table, usage);
    if (missing.length === 0) continue;

    const missingSet = new Set(missing.map((m) => m.column.toLowerCase()));
    const scripts: ReportScriptHit[] = [];
    let missingQueryCount = 0;
    for (const s of usage.scripts) {
      const queries = s.queries.filter((q) => q.whereColumns.some((c) => missingSet.has(c.toLowerCase())));
      if (queries.length === 0) continue;
      missingQueryCount += queries.length;
      scripts.push({ relativePath: s.relativePath, label: s.label, queries });
    }
    missingIndexTables.push({
      tableName: table.name,
      rowCount,
      hasUndeployedChanges: hasUndeployed,
      missingColumns: missing.map((m) => m.column),
      scriptCount: scripts.length,
      missingQueryCount,
      multiHit: scripts.length > 1 || missingQueryCount > 1,
      scripts,
    });
  }

  missingIndexTables.sort((a, b) =>
    Number(b.multiHit) - Number(a.multiHit) ||
    b.missingQueryCount - a.missingQueryCount ||
    b.scriptCount - a.scriptCount ||
    (b.rowCount ?? -1) - (a.rowCount ?? -1) ||
    a.tableName.localeCompare(b.tableName),
  );
  unusedTables.sort((a, b) => (b.rowCount ?? -1) - (a.rowCount ?? -1) || a.tableName.localeCompare(b.tableName));
  undeployedTables.sort((a, b) => a.tableName.localeCompare(b.tableName));

  return {
    environment: input.environment,
    authorName: input.authorName.trim(),
    generatedAt: input.generatedAt,
    summary: {
      totalTables: input.tables.length,
      usedTables,
      unusedTables: unusedTables.length,
      missingIndexTables: missingIndexTables.length,
      undeployedTables: undeployedTables.length,
    },
    missingIndexTables,
    unusedTables,
    undeployedTables,
  };
}

/** Renders the report as Markdown (with clickable relative links from metadata/data-tables-report.md). */
export function renderDataTablesReportMarkdown(report: DataTablesReportModel): string {
  const out: string[] = [
    `# Data Tables Report — ${report.environment}`,
    "",
    `- **Generated:** ${report.generatedAt}`,
  ];
  if (report.authorName !== "") out.push(`- **Author:** ${report.authorName}`);
  out.push(
    "",
    "## Summary",
    "",
    "| Metric | Count |",
    "| --- | ---: |",
    `| Total Data Tables | ${report.summary.totalTables} |`,
    `| Used in BML | ${report.summary.usedTables} |`,
    `| Unused in BML | ${report.summary.unusedTables} |`,
    `| Tables with Missing Indexes | ${report.summary.missingIndexTables} |`,
    `| Tables with Undeployed Changes | ${report.summary.undeployedTables} |`,
    "",
    "## Tables with Missing Indexes",
    "",
  );

  if (report.missingIndexTables.length === 0) {
    out.push("No missing indexes detected across analyzed BML scripts.", "");
  } else {
    for (const t of report.missingIndexTables) {
      const priority = t.multiHit ? " *(High priority: multiple files/queries)*" : "";
      const undeployed = t.hasUndeployedChanges ? " — **Has undeployed changes**" : "";
      out.push(
        `### ${t.tableName}${priority}`,
        "",
        `- **Records:** ${fmtRows(t.rowCount)}${undeployed}`,
        `- **Missing index columns:** ${t.missingColumns.map((c) => `\`${c}\``).join(", ")}`,
        `- **Affected:** ${t.scriptCount} script${t.scriptCount === 1 ? "" : "s"}, ${t.missingQueryCount} BMQL quer${t.missingQueryCount === 1 ? "y" : "ies"}`,
        "",
      );
      for (const s of t.scripts) {
        out.push(`- **[${s.label}](../${s.relativePath})**`);
        for (const q of s.queries) {
          const tag = q.dynamic ? " *(dynamic)*" : "";
          out.push(`  - Line ${q.line}${tag}: \`${q.sql.replace(/`/g, "'")}\``);
        }
      }
      out.push("");
    }
  }

  out.push("## Unused Data Tables", "");
  if (report.unusedTables.length === 0) {
    out.push("All data tables are referenced by at least one BML script.", "");
  } else {
    out.push("| Table | Records | Undeployed Changes |", "| --- | ---: | --- |");
    for (const t of report.unusedTables) {
      out.push(`| ${t.tableName} | ${fmtRows(t.rowCount)} | ${t.hasUndeployedChanges ? "Yes" : "No"} |`);
    }
    out.push("");
  }

  out.push("## Tables with Undeployed Changes", "");
  if (report.undeployedTables.length === 0) {
    out.push("No tables have undeployed changes.", "");
  } else {
    out.push("| Table | Records |", "| --- | ---: |");
    for (const t of report.undeployedTables) {
      out.push(`| ${t.tableName} | ${fmtRows(t.rowCount)} |`);
    }
    out.push("");
  }

  return out.join("\n");
}

// Argano brand palette + semantic status colors for the PDF report.
const ARGANO_NAVY: Rgb = [0.039, 0.133, 0.251]; // #0A2240
const ARGANO_BLUE: Rgb = [0.0, 0.467, 0.784]; // #0077C8
const ARGANO_ICE: Rgb = [0.941, 0.961, 0.98]; // #F0F5FA
const BORDER: Rgb = [0.81, 0.85, 0.9];
const TEXT: Rgb = [0.118, 0.161, 0.231];
const MUTED: Rgb = [0.392, 0.455, 0.545];
const WHITE: Rgb = [1, 1, 1];
const RED: Rgb = [0.776, 0.157, 0.157]; // #C62828
const RED_BG: Rgb = [0.996, 0.949, 0.949];
const AMBER: Rgb = [0.706, 0.325, 0.035]; // #B45309
const AMBER_BG: Rgb = [1.0, 0.984, 0.922];
const GREEN: Rgb = [0.082, 0.502, 0.239];
const GREEN_BG: Rgb = [0.941, 0.992, 0.957];

function addMissingIndexBlocks(blocks: PdfBlock[], report: DataTablesReportModel): void {
  blocks.push({ kind: "section", title: "Tables with Missing Indexes", color: ARGANO_NAVY, accent: ARGANO_BLUE });
  if (report.missingIndexTables.length === 0) {
    blocks.push({ kind: "paragraph", text: "No missing indexes detected across analyzed BML scripts.", color: GREEN, gapAfter: 8 });
    return;
  }
  blocks.push({
    kind: "table",
    columns: [
      { header: "Table", width: 0.25 },
      { header: "Priority", width: 0.11 },
      { header: "Records", width: 0.12, align: "right" },
      { header: "Scripts", width: 0.09, align: "right" },
      { header: "Queries", width: 0.09, align: "right" },
      { header: "Missing Index Columns", width: 0.34 },
    ],
    rows: report.missingIndexTables.map((t) => [
      { text: t.tableName, bold: true },
      t.multiHit ? { text: "HIGH", color: RED, bold: true } : { text: "Normal", color: MUTED },
      fmtRows(t.rowCount),
      String(t.scriptCount),
      String(t.missingQueryCount),
      t.missingColumns.join(", "),
    ]),
    headerBg: ARGANO_NAVY,
    stripeBg: ARGANO_ICE,
    border: BORDER,
    textColor: TEXT,
  });
  blocks.push({ kind: "section", title: "Missing Index Details & BMQL Queries", color: ARGANO_NAVY, accent: ARGANO_BLUE });
  for (const t of report.missingIndexTables) {
    const badges: { text: string; bg: Rgb; fg: Rgb }[] = [];
    if (t.multiHit) badges.push({ text: "HIGH PRIORITY", bg: RED, fg: WHITE });
    if (t.hasUndeployedChanges) badges.push({ text: "UNDEPLOYED", bg: AMBER, fg: WHITE });
    blocks.push({
      kind: "cardHeader",
      title: t.tableName,
      badges,
      subtitle: `Records: ${fmtRows(t.rowCount)}  |  Missing columns: ${t.missingColumns.join(", ")}  |  ${t.scriptCount} script(s), ${t.missingQueryCount} query(ies)`,
      accent: t.multiHit ? RED : AMBER,
      bg: t.multiHit ? RED_BG : AMBER_BG,
      titleColor: ARGANO_NAVY,
      subColor: TEXT,
    });
    for (const s of t.scripts) {
      blocks.push({
        kind: "codeBox",
        label: `${s.label} (${s.relativePath})`,
        lines: s.queries.map((q) => `Line ${q.line}${q.dynamic ? " (dynamic)" : ""}: ${q.sql}`),
        bg: ARGANO_ICE,
        accent: ARGANO_BLUE,
        labelColor: ARGANO_NAVY,
        codeColor: TEXT,
      });
    }
  }
}

function addUnusedAndUndeployedBlocks(blocks: PdfBlock[], report: DataTablesReportModel): void {
  blocks.push({ kind: "section", title: "Unused Data Tables", color: ARGANO_NAVY, accent: ARGANO_BLUE });
  if (report.unusedTables.length === 0) {
    blocks.push({ kind: "paragraph", text: "All data tables are referenced by at least one BML script.", color: GREEN, gapAfter: 8 });
  } else {
    blocks.push({
      kind: "table",
      columns: [
        { header: "Table", width: 0.56 },
        { header: "Records", width: 0.2, align: "right" },
        { header: "Undeployed Changes", width: 0.24 },
      ],
      rows: report.unusedTables.map((t) => [
        t.tableName,
        fmtRows(t.rowCount),
        t.hasUndeployedChanges ? { text: "Yes", color: RED, bold: true } : { text: "No", color: MUTED },
      ]),
      headerBg: ARGANO_NAVY,
      stripeBg: ARGANO_ICE,
      border: BORDER,
      textColor: TEXT,
    });
  }

  blocks.push({ kind: "section", title: "Tables with Undeployed Changes", color: ARGANO_NAVY, accent: RED });
  if (report.undeployedTables.length === 0) {
    blocks.push({ kind: "paragraph", text: "No tables have undeployed changes.", color: GREEN });
  } else {
    blocks.push({
      kind: "table",
      columns: [
        { header: "Table", width: 0.72 },
        { header: "Records", width: 0.28, align: "right" },
      ],
      rows: report.undeployedTables.map((t) => [{ text: t.tableName, bold: true, color: RED }, fmtRows(t.rowCount)]),
      headerBg: ARGANO_NAVY,
      stripeBg: RED_BG,
      border: BORDER,
      textColor: TEXT,
    });
  }
}

/** Renders the report as a styled, Argano-branded multi-page PDF document (pure TypeScript, zero dependencies). */
export function renderDataTablesReportPdf(report: DataTablesReportModel): Uint8Array {
  const metaLines = [`Generated: ${report.generatedAt}`];
  if (report.authorName !== "") metaLines.push(`Author: ${report.authorName}`);
  const blocks: PdfBlock[] = [
    {
      kind: "banner",
      title: "Data Tables Report",
      subtitle: report.environment,
      meta: metaLines,
      bg: ARGANO_NAVY,
      accent: ARGANO_BLUE,
    },
    {
      kind: "kpiRow",
      items: [
        { label: "Total Tables", value: String(report.summary.totalTables), accent: ARGANO_NAVY, bg: ARGANO_ICE },
        { label: "Used in BML", value: String(report.summary.usedTables), accent: GREEN, bg: GREEN_BG },
        { label: "Missing Indexes", value: String(report.summary.missingIndexTables), accent: AMBER, bg: AMBER_BG },
        { label: "Unused in BML", value: String(report.summary.unusedTables), accent: MUTED, bg: ARGANO_ICE },
        { label: "Undeployed", value: String(report.summary.undeployedTables), accent: RED, bg: RED_BG },
      ],
    },
  ];
  addMissingIndexBlocks(blocks, report);
  addUnusedAndUndeployedBlocks(blocks, report);

  return buildStyledPdfDocument(blocks, {
    title: `Data Tables Report - ${report.environment}`,
    author: report.authorName || undefined,
    headerText: `Data Tables Report - ${report.environment}`,
    footerLeft: "Argano Oracle CPQ BML",
  });
}
