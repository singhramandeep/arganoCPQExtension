// How many lines a Script has: code, comment or blank, each line exactly one of them. Also the texts the Explorer shows.

import { counted } from "./counted.ts";
import { lex } from "./lexer.ts";
import { buildLineStarts, lineOf } from "./lines.ts";

export interface ScriptSize {
  total: number;
  code: number;
  comment: number;
  blank: number;
  /** Comment blocks between slash-star and star-slash. */
  blocks: number;
}

/** The Scripts of one row of the Explorer together. */
export interface ScriptsSummary {
  scripts: number;
  undeployed: number;
  size: ScriptSize;
}

/** A line with any code is code. Every other line that a comment touches is a comment line, also an empty one inside a block. */
export function countLines(source: string): ScriptSize {
  const { tokens, comments, diagnostics } = lex(source);
  const starts = buildLineStarts(source);
  // A line end at the end of the file does not start another line.
  const total = source === "" ? 0 : starts.length - (source.endsWith("\n") ? 1 : 0);
  const linesOf = (spans: readonly { start: number; end: number }[]): Set<number> => {
    const lines = new Set<number>();
    for (const { start, end } of spans) {
      if (end > start) for (let line = lineOf(starts, start); line <= lineOf(starts, end - 1) && line < total; line++) lines.add(line);
    }
    return lines;
  };
  // The lexer reports a character that is not BML and makes no token of it; it is no comment either.
  const strays = diagnostics.filter((d) => !comments.some((c) => c.start === d.start));
  const code = linesOf([...tokens, ...strays]);
  const comment = [...linesOf(comments)].filter((line) => !code.has(line)).length;
  return { total, code: code.size, comment, blank: total - code.size - comment, blocks: comments.filter((c) => c.block).length };
}

export function addSizes(sizes: readonly ScriptSize[]): ScriptSize {
  const sum: ScriptSize = { total: 0, code: 0, comment: 0, blank: 0, blocks: 0 };
  for (const size of sizes) {
    sum.total += size.total;
    sum.code += size.code;
    sum.comment += size.comment;
    sum.blank += size.blank;
    sum.blocks += size.blocks;
  }
  return sum;
}

const number = (n: number): string => n.toLocaleString("en-US");

/** `42 scripts · 12,480 lines · 3 not deployed` */
export function sizeText({ scripts, undeployed, size }: ScriptsSummary): string {
  return [counted(scripts, "script"), counted(size.total, "line"), ...(undeployed > 0 ? [`${number(undeployed)} not deployed`] : [])].join(" · ");
}

/** `120 lines: 90 code, 20 comment, 10 blank` */
export const sizeSplit = (size: ScriptSize): string => `${counted(size.total, "line")}: ${number(size.code)} code, ${number(size.comment)} comment, ${number(size.blank)} blank`;

export const sizeTooltip = (size: ScriptSize): string => `${sizeSplit(size)}\n${counted(size.blocks, "comment block")}`;
