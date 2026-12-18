// Pure Data Tables Report builder + Markdown and PDF renderers.

import type { ParsedDataTable } from "./data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "./data-table-usage.ts";
import type { DataTableQueryMatch, DataTableUsageFile } from "./data-table-usage.ts";
import { buildPdfDocument } from "./pdf-writer.ts";
import type { PdfLine } from "./pdf-writer.ts";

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

/** Renders the report as a multi-page PDF document (pure TypeScript, zero dependencies). */
export function renderDataTablesReportPdf(report: DataTablesReportModel): Uint8Array {
  const lines: PdfLine[] = [
    { text: `Data Tables Report - ${report.environment}`, font: "F2", size: 16, gapAfter: 4 },
    { text: `Generated: ${report.generatedAt}`, font: "F1", size: 9 },
  ];
  if (report.authorName !== "") {
    lines.push({ text: `Author: ${report.authorName}`, font: "F1", size: 9, gapAfter: 8 });
  } else {
    lines[lines.length - 1].gapAfter = 8;
  }

  lines.push(
    { text: "Summary", font: "F2", size: 13, gapAfter: 3 },
    { text: `Total Data Tables: ${report.summary.totalTables}   |   Used in BML: ${report.summary.usedTables}   |   Unused in BML: ${report.summary.unusedTables}`, font: "F1", size: 10 },
    { text: `Tables with Missing Indexes: ${report.summary.missingIndexTables}   |   Undeployed Changes: ${report.summary.undeployedTables}`, font: "F1", size: 10, gapAfter: 10 },
    { text: "Tables with Missing Indexes", font: "F2", size: 13, gapAfter: 4 },
  );

  if (report.missingIndexTables.length === 0) {
    lines.push({ text: "No missing indexes detected across analyzed BML scripts.", font: "F1", size: 10, gapAfter: 10 });
  } else {
    for (const t of report.missingIndexTables) {
      const badge = t.multiHit ? " [HIGH PRIORITY]" : "";
      const undep = t.hasUndeployedChanges ? " [UNDEPLOYED]" : "";
      lines.push(
        { text: `${t.tableName}${badge}${undep}`, font: "F2", size: 11, gapAfter: 1 },
        { text: `Records: ${fmtRows(t.rowCount)} | Missing columns: ${t.missingColumns.join(", ")} | ${t.scriptCount} script(s), ${t.missingQueryCount} query(ies)`, font: "F1", size: 9, indent: 8, gapAfter: 2 },
      );
      for (const s of t.scripts) {
        lines.push({ text: `${s.label} (${s.relativePath})`, font: "F2", size: 9, indent: 14 });
        for (const q of s.queries) {
          const tag = q.dynamic ? " (dynamic)" : "";
          lines.push({ text: `Line ${q.line}${tag}: ${q.sql}`, font: "F3", size: 8, indent: 22, gapAfter: 2 });
        }
      }
      lines.push({ text: "", font: "F1", size: 6 });
    }
  }

  lines.push({ text: "Unused Data Tables", font: "F2", size: 13, gapAfter: 4 });
  if (report.unusedTables.length === 0) {
    lines.push({ text: "All data tables are referenced by at least one BML script.", font: "F1", size: 10, gapAfter: 8 });
  } else {
    for (const t of report.unusedTables) {
      const undep = t.hasUndeployedChanges ? " [UNDEPLOYED]" : "";
      lines.push({ text: `- ${t.tableName} (Records: ${fmtRows(t.rowCount)})${undep}`, font: "F1", size: 9, indent: 8 });
    }
    lines.push({ text: "", font: "F1", size: 6 });
  }

  lines.push({ text: "Tables with Undeployed Changes", font: "F2", size: 13, gapAfter: 4 });
  if (report.undeployedTables.length === 0) {
    lines.push({ text: "No tables have undeployed changes.", font: "F1", size: 10 });
  } else {
    for (const t of report.undeployedTables) {
      lines.push({ text: `- ${t.tableName} (Records: ${fmtRows(t.rowCount)})`, font: "F1", size: 9, indent: 8 });
    }
  }

  return buildPdfDocument(lines, {
    title: `Data Tables Report - ${report.environment}`,
    author: report.authorName || undefined,
  });
}
