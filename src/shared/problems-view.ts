// Ordering and summary for the BML Problems view (the problems of the active BML file). No vscode imports.

export type ProblemSeverity = "error" | "warning" | "info" | "hint";

/** One diagnostic, with zero-based positions. */
export interface ProblemItem {
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  severity: ProblemSeverity;
  message: string;
}

const SEVERITY_ORDER: readonly ProblemSeverity[] = ["error", "warning", "info", "hint"];

/** A copy of the problems in document order (by line, then column). */
export function sortProblems(problems: readonly ProblemItem[]): ProblemItem[] {
  return [...problems].sort((a, b) => a.line - b.line || a.character - b.character);
}

function countOf(problems: readonly ProblemItem[], severity: ProblemSeverity): number {
  return problems.filter((p) => p.severity === severity).length;
}

function labelOf(severity: ProblemSeverity, count: number): string {
  const plural = count === 1 ? "" : "s";
  const word = severity === "info" ? "info" : `${severity}${plural}`;
  return `${count} ${word}`;
}

/** "2 errors, 1 warning", or "No problems" when there are none. */
export function problemsDescription(problems: readonly ProblemItem[]): string {
  const parts = SEVERITY_ORDER.map((severity) => ({ severity, count: countOf(problems, severity) }))
    .filter((part) => part.count > 0)
    .map((part) => labelOf(part.severity, part.count));
  return parts.length === 0 ? "No problems" : parts.join(", ");
}

/** Errors + warnings only — the same number VS Code paints on Explorer / tree resource badges. */
export function problemBadgeCount(problems: readonly Pick<ProblemItem, "severity">[]): number {
  return problems.filter((p) => p.severity === "error" || p.severity === "warning").length;
}

/** Appends a problem count to a tree description so every script row can show it, not only the active file. */
export function withProblemBadge(description: string | undefined, count: number): string | undefined {
  if (count <= 0) return description;
  return description !== undefined && description !== "" ? `${description} · ${count}` : String(count);
}
