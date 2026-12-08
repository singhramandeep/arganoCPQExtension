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
