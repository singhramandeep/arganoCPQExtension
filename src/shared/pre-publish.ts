// Pure pre-publish guardrail audit for BML scripts before pushing to CPQ.

import { MAX_CYCLOMATIC_COMPLEXITY, MAX_LINE_COUNT, MAX_NESTING_DEPTH } from "./complexity.ts";
import type { ScriptMetrics } from "./complexity.ts";
import { counted } from "./counted.ts";
import type { Diagnostic } from "./diagnostics.ts";
import type { Comment } from "./lexer.ts";
import { applySuppressions } from "./suppressions.ts";
import type { RuleSettings } from "./suppressions.ts";
import type { FileValidationStatus } from "./script-status.ts";

export interface PrePublishIssue {
  filePath: string;
  severity: "error" | "warning";
  rule: string;
  message: string;
  /** The line of the first one, when the problem is at a place in the code. */
  line?: number;
}

export interface PrePublishAuditInput {
  filePath: string;
  source: string;
  validationStatus: FileValidationStatus;
  diagnostics: readonly Diagnostic[];
  metrics: ScriptMetrics;
  /** `//bml-ignore` comments of the script and its `.bmlrules.json` settings. */
  suppress?: { comments: readonly Comment[]; rules: RuleSettings };
}

type Issue = Omit<PrePublishIssue, "filePath">;

const lineAt = (source: string, offset: number): number => source.slice(0, offset).split("\n").length;

const VERIFY_TAG_RE = /\/\/\s*VERIFY_VARIABLE\b/g;

function statusIssues(validationStatus: FileValidationStatus, source: string): Issue[] {
  const issues: Issue[] = [];
  if (validationStatus === "failed") {
    issues.push({ severity: "error", rule: "validation-status", message: "Last CPQ server validation failed." });
  } else if (validationStatus === "dirty" || validationStatus === "unknown") {
    issues.push({ severity: "error", rule: "validation-status", message: "Not validated on the CPQ server since last edit." });
  }
  const verifyCount = source.match(VERIFY_TAG_RE)?.length ?? 0;
  if (verifyCount > 0) issues.push({ severity: "error", rule: "verify-variable", message: `${verifyCount} unverified //VERIFY_VARIABLE tag(s) remain.`, line: lineAt(source, source.search(VERIFY_TAG_RE)) });
  return issues;
}

const COUNTED: readonly { rule: string; severity: Issue["severity"]; message: (n: number) => string }[] = [
  { rule: "undeclared-library", severity: "error", message: (n) => `${n} undeclared library call(s) missing from -meta.json.` },
  { rule: "print-statement", severity: "warning", message: (n) => `${n} print statement(s) found — set DEBUG_PRINT to false, remove them or comment them out before publishing.` },
  { rule: "string-concat-in-loop", severity: "warning", message: (n) => `${n} string concatenation(s) inside loops — consider stringbuilder().` },
  { rule: "bmql-in-loop", severity: "warning", message: (n) => `${n} bmql() call(s) inside loops (N+1 query risk).` },
];

function countedIssues(diagnostics: readonly Diagnostic[], source: string): Issue[] {
  return COUNTED.flatMap(({ rule, severity, message }) => {
    const found = diagnostics.filter((d) => d.code === rule);
    return found.length > 0 ? [{ severity, rule, message: message(found.length), line: lineAt(source, Math.min(...found.map((d) => d.start))) }] : [];
  });
}

function metricIssues(metrics: ScriptMetrics): Issue[] {
  const issues: Issue[] = [];
  if (metrics.cyclomaticComplexity > MAX_CYCLOMATIC_COMPLEXITY) {
    issues.push({ severity: "warning", rule: "high-complexity", message: `High cyclomatic complexity (${metrics.cyclomaticComplexity} > ${MAX_CYCLOMATIC_COMPLEXITY}).` });
  }
  if (metrics.maxNestingDepth > MAX_NESTING_DEPTH) {
    issues.push({ severity: "warning", rule: "deep-nesting", message: `Deep nesting depth (${metrics.maxNestingDepth} > ${MAX_NESTING_DEPTH}).` });
  }
  if (metrics.lineCount > MAX_LINE_COUNT) {
    issues.push({ severity: "warning", rule: "large-script", message: `Large script (${metrics.lineCount} lines > ${MAX_LINE_COUNT}).` });
  }
  return issues;
}

export function auditScriptForPublish(input: PrePublishAuditInput): PrePublishIssue[] {
  const { filePath, source, validationStatus, metrics } = input;
  const suppress = input.suppress ?? { comments: [], rules: {} };
  const bmqlInLoop: Diagnostic[] = metrics.bmqlInLoopOffsets.map((o) => ({ code: "bmql-in-loop", severity: "warning", message: "", start: o.start, end: o.end }));
  const diagnostics = applySuppressions([...input.diagnostics, ...bmqlInLoop], source, suppress.comments, {});
  return [...statusIssues(validationStatus, source), ...countedIssues(diagnostics, source), ...metricIssues(metrics)]
    .filter((issue) => suppress.rules[issue.rule] !== "off")
    .map((issue) => ({ filePath, ...issue }));
}

export interface PrePublishSummary {
  /** False also when nothing was checked. */
  passed: boolean;
  message: string;
}

/** The result shown to the user. `checked` does not count the Left-out files, which the check skips. */
export function prePublishSummary(checked: number, leftOut: number, issues: readonly PrePublishIssue[]): PrePublishSummary {
  if (checked === 0) {
    return { passed: false, message: `Pre-Publish Check did not check anything: every file to check is left out of the checks (${counted(leftOut, "left-out file")}).` };
  }
  const skipped = leftOut === 0 ? "" : ` ${counted(leftOut, "left-out file was", "left-out files were")} skipped.`;
  if (issues.length === 0) return { passed: true, message: `Pre-Publish Check passed for ${checked} file(s). Ready to publish.${skipped}` };
  const errors = issues.filter((i) => i.severity === "error").length;
  return { passed: false, message: `Pre-Publish Check found ${errors} error(s) and ${issues.length - errors} warning(s) across ${checked} file(s).${skipped}` };
}
