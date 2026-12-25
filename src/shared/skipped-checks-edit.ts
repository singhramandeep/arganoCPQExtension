// The actions of the Skipped Checks page: take one rule out of a `//bml-ignore`, or remove a `//VERIFY_VARIABLE`. Pure.

import type { Comment } from "./lexer.ts";
import type { TextEdit } from "./features/navigation.ts";
import { buildLineStarts } from "./lines.ts";
import { parse } from "./parser.ts";
import { ignoredCodesOf, readDirectives } from "./suppressions.ts";
import type { LineDirectives } from "./suppressions.ts";

/** The comment with the spaces before it. */
function removalOf(source: string, { start, end }: Comment): TextEdit {
  const before = /[ \t]*$/.exec(source.slice(0, start))![0].length;
  return { start: start - before, end, newText: "" };
}

const directivesOf = (source: string): LineDirectives => readDirectives(parse(source).comments, buildLineStarts(source));

/** The text without the rule and one separator beside it. Everything else, such as a reason, stays as it is written. */
function withoutRule(commentText: string, rule: string): string {
  const [head] = /^\/\/\s*bml-ignore\s+/.exec(commentText)!;
  // Codes at the even places, with what separates them between.
  const parts = commentText.slice(head.length).trimEnd().split(/([\s,]+)/);
  for (let i = parts.length - 1; i >= 0; i -= 2) {
    if (parts[i] === rule) parts.splice(i === parts.length - 1 && i > 0 ? i - 1 : i, 2);
  }
  return head + parts.join("");
}

/** `line` is counted from 1, as on the page. Null when that line does not ignore the rule. */
export function removeIgnoredRule(source: string, line: number, rule: string): TextEdit | null {
  const comment = directivesOf(source).ignoreComments.get(line - 1);
  const codes = comment === undefined ? null : ignoredCodesOf(comment.text);
  if (comment === undefined || !codes?.includes(rule)) return null;
  if (codes.every((code) => code === rule)) return removalOf(source, comment);
  return { start: comment.start, end: comment.start + comment.text.trimEnd().length, newText: withoutRule(comment.text, rule) };
}

/** `line` is counted from 1, as on the page. Null when that line has no `//VERIFY_VARIABLE`. */
export function removeVerifyComment(source: string, line: number): TextEdit | null {
  const comment = directivesOf(source).verify.get(line - 1);
  return comment === undefined ? null : removalOf(source, comment);
}
