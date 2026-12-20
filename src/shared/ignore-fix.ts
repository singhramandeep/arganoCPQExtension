// The "Ignore this warning" quick fix: adds `//bml-ignore <code>` to the line of the warning, or extends one already there.

import { DIAGNOSTIC_CODES } from "./diagnostics.ts";
import type { Comment } from "./lexer.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import { ignoredCodesOf } from "./suppressions.ts";

export interface IgnoreEdit {
  /** Offsets of the line's text, without its line break. */
  start: number;
  end: number;
  newText: string;
}

const NOT_IGNORABLE = new Set(["verify-variable", "unknown-ignore-rule"]);

/** Rule codes that `//bml-ignore` can silence. The verify tag and the ignore-rule warning cannot be. */
export function isIgnorableCode(code: string): boolean {
  return DIAGNOSTIC_CODES.includes(code) && !NOT_IGNORABLE.has(code);
}

/** The text of a line, excluding its line break (a CRLF counts as one). */
function lineSpan(source: string, lineStarts: readonly number[], line: number): { start: number; end: number } {
  const start = lineStarts[line];
  const next = line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : source.length;
  const end = next > start && source[next - 1] === "\r" ? next - 1 : next;
  return { start, end };
}

/** The line's own `//` comments, ignoring block comments. */
function lineCommentsOn(comments: readonly Comment[], lineStarts: readonly number[], line: number): Comment[] {
  return comments.filter((c) => !c.block && lineOf(lineStarts, c.start) === line);
}

/** True when a block comment opened on the line is still open at the line's end, so a comment added there would be inside it. */
function opensBlockComment(comments: readonly Comment[], lineEnd: number): boolean {
  return comments.some((c) => c.block && c.start < lineEnd && c.end > lineEnd);
}

/**
 * The line's text with `code` added to the `//bml-ignore` comment at its end, or null when that comment already
 * lists the code or is not an ignore comment. A bare `//bml-ignore` gets the code with no comma.
 */
function extendIgnoreComment(text: string, lineStart: number, comment: Comment, code: string): string | null {
  const codes = ignoredCodesOf(comment.text);
  if (codes === null || codes.includes(code)) return null;
  const commentText = comment.text.trimEnd();
  const head = text.slice(0, comment.start - lineStart);
  const tail = text.slice(comment.start - lineStart + commentText.length);
  const extended = codes.length === 0 ? `//bml-ignore ${code}` : `${commentText}, ${code}`;
  return `${head}${extended}${tail}`;
}

/**
 * The replacement for line `line` (zero-based) that makes `code` ignored on that line, or null when there is
 * nothing to do: the code is not ignorable, the line already ignores it, the line has another comment
 * (a line can carry one `//` comment, so the ignore cannot be added beside it), or a block comment is open at its end.
 */
export function ignoreEditFor(source: string, comments: readonly Comment[], line: number, code: string): IgnoreEdit | null {
  if (!isIgnorableCode(code)) return null;
  const lineStarts = buildLineStarts(source);
  if (line < 0 || line >= lineStarts.length) return null;
  const { start, end } = lineSpan(source, lineStarts, line);
  if (opensBlockComment(comments, end)) return null;
  const text = source.slice(start, end);
  const onLine = lineCommentsOn(comments, lineStarts, line);
  if (onLine.length === 0) return { start, end, newText: `${text.trimEnd()} //bml-ignore ${code}` };
  if (onLine.length > 1) return null;
  const newText = extendIgnoreComment(text, start, onLine[0], code);
  return newText === null ? null : { start, end, newText };
}
