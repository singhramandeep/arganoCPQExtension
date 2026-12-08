// Pure pre-publish guardrail audit for BML scripts before pushing to CPQ.

import { MAX_CYCLOMATIC_COMPLEXITY, MAX_LINE_COUNT, MAX_NESTING_DEPTH } from "./complexity.ts";
import type { ScriptMetrics } from "./complexity.ts";
import type { Diagnostic } from "./diagnostics.ts";
import type { FileValidationStatus } from "./validation-state.ts";

export interface PrePublishIssue {
  filePath: string;
  severity: "error" | "warning";
  rule: string;
  message: string;
}

export interface PrePublishAuditInput {
  filePath: string;
  source: string;
  validationStatus: FileValidationStatus;
  diagnostics: readonly Diagnostic[];
  metrics: ScriptMetrics;
}

const VERIFY_TAG_RE = /\/\/\s*VERIFY_VARIABLE\b/g;

export function auditScriptForPublish(input: PrePublishAuditInput): PrePublishIssue[] {
  const issues: PrePublishIssue[] = [];
  const { filePath, source, validationStatus, diagnostics, metrics } = input;

  if (validationStatus === "failed") {
    issues.push({ filePath, severity: "error", rule: "validation-status", message: "Last CPQ server validation failed." });
  } else if (validationStatus === "dirty" || validationStatus === "unknown") {
    issues.push({ filePath, severity: "error", rule: "validation-status", message: "Not validated on the CPQ server since last edit." });
  }

  const verifyMatches = source.match(VERIFY_TAG_RE);
  if (verifyMatches !== null && verifyMatches.length > 0) {
    issues.push({ filePath, severity: "error", rule: "verify-variable", message: `${verifyMatches.length} unverified //VERIFY_VARIABLE tag(s) remain.` });
  }

  const undeclaredLibs = diagnostics.filter((d) => d.code === "undeclared-library").length;
  if (undeclaredLibs > 0) {
    issues.push({ filePath, severity: "error", rule: "undeclared-library", message: `${undeclaredLibs} undeclared library call(s) missing from -meta.json.` });
  }

  const prints = diagnostics.filter((d) => d.code === "print-statement").length;
  if (prints > 0) {
    issues.push({ filePath, severity: "warning", rule: "print-statement", message: `${prints} print statement(s) found — remove or comment out before publishing.` });
  }

  const loopConcats = diagnostics.filter((d) => d.code === "string-concat-in-loop").length;
  if (loopConcats > 0) {
    issues.push({ filePath, severity: "warning", rule: "string-concat-in-loop", message: `${loopConcats} string concatenation(s) inside loops — consider stringbuilder().` });
  }

  if (metrics.cyclomaticComplexity > MAX_CYCLOMATIC_COMPLEXITY) {
    issues.push({
      filePath,
      severity: "warning",
      rule: "high-complexity",
      message: `High cyclomatic complexity (${metrics.cyclomaticComplexity} > ${MAX_CYCLOMATIC_COMPLEXITY}).`,
    });
  }

  if (metrics.maxNestingDepth > MAX_NESTING_DEPTH) {
    issues.push({
      filePath,
      severity: "warning",
      rule: "deep-nesting",
      message: `Deep nesting depth (${metrics.maxNestingDepth} > ${MAX_NESTING_DEPTH}).`,
    });
  }

  if (metrics.lineCount > MAX_LINE_COUNT) {
    issues.push({
      filePath,
      severity: "warning",
      rule: "large-script",
      message: `Large script (${metrics.lineCount} lines > ${MAX_LINE_COUNT}).`,
    });
  }

  if (metrics.bmqlInLoopOffsets.length > 0) {
    issues.push({
      filePath,
      severity: "warning",
      rule: "bmql-in-loop",
      message: `${metrics.bmqlInLoopOffsets.length} bmql() call(s) inside loops (N+1 query risk).`,
    });
  }

  return issues;
}
