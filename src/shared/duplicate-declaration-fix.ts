// The quick fix for a Duplicate declaration: deletes the first declaration. The rule decides whether that is safe and
// passes the statement on with the warning; here is only which characters go. Pure.

import { createHash } from "node:crypto";
import type { Span } from "./ast.ts";
import type { Diagnostic } from "./diagnostics.ts";

export interface FixEdit extends Span {
  newText: string;
}

function hashOf(source: string): string {
  return createHash("sha256").update(source).digest("hex").slice(0, 16);
}

/** True when `source` is still the text that the rule judged. */
export function isJudgedText(source: string, judgedText: string | undefined): boolean {
  return judgedText === hashOf(source);
}

/** What the rule adds to a warning whose second declaration can get its own name. */
export function renameData(source: string, secondName: Span, suggestion: string): Record<string, string> {
  return { renameStart: String(secondName.start), suggestion, judgedText: hashOf(source) };
}

/** What the rule adds to a warning that has the fix: the statement to delete, and which text it judged. */
export function removalData(source: string, statement: Span): Record<string, string> {
  return { removeStart: String(statement.start), removeEnd: String(statement.end), judgedText: hashOf(source) };
}

/** The whole line (or lines) when nothing else is on it. Otherwise the statement and the spaces that separated it. */
function spanToDelete(source: string, { start, end }: Span): Span {
  const linePrefix = source.slice(source.lastIndexOf("\n", start - 1) + 1, start);
  const indent = /[ \t]*$/.exec(linePrefix)![0];
  const after = end + /^[ \t]*/.exec(source.slice(end))![0].length;
  const lineBreak = /^(?:\r?\n|$)/.exec(source.slice(after));
  if (lineBreak === null) return { start, end: after };
  if (indent === linePrefix) return { start: start - indent.length, end: after + lineBreak[0].length };
  return { start: start - indent.length, end: after };
}

/** The edit for this warning, or null when it has no fix or `source` is no longer the text that the rule judged. */
export function duplicateDeclarationEdit(source: string, diagnostic: Pick<Diagnostic, "code" | "data">): FixEdit | null {
  const { removeStart, removeEnd, judgedText } = diagnostic.data ?? {};
  if (diagnostic.code !== "duplicate-declaration" || removeStart === undefined || !isJudgedText(source, judgedText)) return null;
  return { ...spanToDelete(source, { start: Number(removeStart), end: Number(removeEnd) }), newText: "" };
}
