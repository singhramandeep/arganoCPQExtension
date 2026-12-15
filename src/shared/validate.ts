// Pure helpers for CPQ server-side BML validation (/rest/v19/adminMeta/actions/validate).

import { normalizePath } from "./pathing.ts";

export interface ValidationErrorItem {
  line: number | null;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationErrorItem[];
  raw: string;
}

const LAYOUT_ROOTS = ["developerTools/", "commerceAndDocuments/"];

/** Extracts the CPQ-relative path starting at `developerTools/` or `commerceAndDocuments/`, or null if outside. */
export function cpqRelativePath(filePath: string): string | null {
  const normalized = normalizePath(filePath);
  for (const root of LAYOUT_ROOTS) {
    const idx = normalized.indexOf(`/${root}`);
    if (idx !== -1) return normalized.slice(idx + 1);
    if (normalized.startsWith(root)) return normalized;
  }
  return null;
}

const ERROR_LINE = /\b(error|failed|exception|invalid)\b/i;
const ZERO_ERROR_SUMMARY = /\b(0|no)\s+error(\(s\)|s)?\b/i;
const LINE_NUMBER = /\bline\s+(\d+)\b/i;

/** Parses the text from CPQ's validation log file(s) into pass/fail and line-numbered error entries. */
export function parseValidationLog(logText: string): ValidationResult {
  const errors: ValidationErrorItem[] = [];
  for (const rawLine of logText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || !ERROR_LINE.test(line) || ZERO_ERROR_SUMMARY.test(line)) continue;
    const match = LINE_NUMBER.exec(line);
    errors.push({
      line: match !== null ? Number.parseInt(match[1], 10) : null,
      message: line,
    });
  }
  return { valid: errors.length === 0, errors, raw: logText };
}

/** Formats a clean, human-readable summary for the Output channel, followed by the raw log. */
export function formatValidationSummary(scriptName: string, envLabel: string, result: ValidationResult): string {
  if (result.valid) {
    return `✅ ${scriptName} — No errors (validated on ${envLabel})`;
  }
  const lines = [`❌ ${scriptName} — ${result.errors.length} error(s) on ${envLabel}:`];
  result.errors.forEach((err, idx) => {
    const cleaned = err.line !== null
      ? err.message.replace(/^error\s*:\s*/i, "").replace(new RegExp(`^line\\s+${err.line}\\s*:\\s*`, "i"), "")
      : err.message;
    const prefix = err.line !== null ? `Line ${err.line}: ` : "";
    lines.push(`  ${idx + 1}. ${prefix}${cleaned}`);
  });
  if (result.raw.trim() !== "") {
    lines.push("--- Raw server log ---", result.raw.trim());
  }
  return lines.join("\n");
}
