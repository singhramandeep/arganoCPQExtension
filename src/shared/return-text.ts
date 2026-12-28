// The return statement of a script as the name of its row, where a rule has several scripts of one type and CPQ gives them
// all the same name. Pure.

import { walk } from "./analysis.ts";
import type { ReturnStatement } from "./ast.ts";
import { lex } from "./lexer.ts";
import { parse } from "./parser.ts";

/** Longer ones make the rest of the row unreadable. */
const MAX_LABEL = 60;

export interface ReturnText {
  /** On one line, cut when it is long. */
  label: string;
  /** On one line, whole. */
  full: string;
}

/** The last return outside every `if` and loop, which gives the real result; without one, the last of all. Null when none has a value. */
export function returnTextOf(source: string): ReturnText | null {
  const { program } = parse(source);
  const all: ReturnStatement[] = [];
  walk(program, (node) => {
    if (node.kind === "Return" && node.value !== null) all.push(node);
  });
  all.sort((a, b) => a.start - b.start);
  const outside = all.filter((statement) => program.body.includes(statement));
  const last = outside[outside.length - 1] ?? all[all.length - 1];
  if (last === undefined) return null;
  let code = source.slice(last.start, last.end);
  for (const { start, end } of [...lex(code).comments].reverse()) code = `${code.slice(0, start)} ${code.slice(end)}`;
  const full = code.replace(/\s+/g, " ").replace(/[\s;]+$/, "");
  // By character, so that the cut never splits one that takes two code units.
  const characters = [...full];
  return { label: characters.length > MAX_LABEL ? `${characters.slice(0, MAX_LABEL - 1).join("").trimEnd()}…` : full, full };
}
