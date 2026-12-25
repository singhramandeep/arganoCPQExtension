// The actions of the Skipped Checks page: take one rule out of a `//bml-ignore`, or remove a `//VERIFY_VARIABLE`. Pure.

import type { Comment } from "./lexer.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import { parse } from "./parser.ts";
import { ignoredCodesOf, readDirectives } from "./suppressions.ts";

export interface CommentEdit {
  start: number;
  end: number;
  newText: string;
}

/** The comment with the spaces before it. */
function removalOf(source: string, { start, end }: Comment): CommentEdit {
  const before = /[ \t]*$/.exec(source.slice(0, start))![0].length;
  return { start: start - before, end, newText: "" };
}

/** `line` is counted from 1, as on the page. Null when that line does not ignore the rule. */
export function removeIgnoredRule(source: string, line: number, rule: string): CommentEdit | null {
  const lineStarts = buildLineStarts(source);
  const comment = parse(source).comments.find((c) => !c.block && lineOf(lineStarts, c.start) === line - 1 && ignoredCodesOf(c.text)?.includes(rule));
  if (comment === undefined) return null;
  const others = ignoredCodesOf(comment.text)!.filter((code) => code !== rule);
  return others.length === 0 ? removalOf(source, comment) : { start: comment.start, end: comment.start + comment.text.trimEnd().length, newText: `//bml-ignore ${others.join(", ")}` };
}

/** `line` is counted from 1, as on the page. Null when that line has no `//VERIFY_VARIABLE`. */
export function removeVerifyComment(source: string, line: number): CommentEdit | null {
  const comment = readDirectives(parse(source).comments, buildLineStarts(source)).verify.get(line - 1);
  return comment === undefined ? null : removalOf(source, comment);
}
