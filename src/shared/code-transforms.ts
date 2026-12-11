// Pure source-code transforms for BML quick fixes and bulk refactoring commands.

import { childrenOf, walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { AssignStatement, Expression, ForStatement, Program, WhileStatement } from "./ast.ts";
import { parse } from "./parser.ts";

export interface LoopStringConcat {
  target: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  rhsStart: number;
  rhsEnd: number;
}

/** Collects appended expressions from a left-associative chain `target + a + b`. Returns null if chain doesn't start with `target`. */
function extractAppendedSpan(expr: Expression, targetName: string): { start: number; end: number } | null {
  if (expr.kind !== "Binary" || expr.operator !== "+") return null;
  if (expr.left.kind === "Identifier" && expr.left.name === targetName) {
    return { start: expr.right.start, end: expr.right.end };
  }
  const leftChain = extractAppendedSpan(expr.left, targetName);
  if (leftChain !== null) {
    return { start: leftChain.start, end: expr.right.end };
  }
  return null;
}

const NUMERIC_CALLS = new Set(["atoi", "atof", "integer", "float", "sizeofarray", "len", "abs", "round", "floor", "ceil"]);

function isNumericExpr(expr: Expression): boolean {
  if (expr.kind === "Number") return true;
  if (expr.kind === "Unary" && (expr.operator === "-" || expr.operator === "+")) return isNumericExpr(expr.operand);
  if (expr.kind === "Call" && expr.callee.kind === "Identifier") return NUMERIC_CALLS.has(expr.callee.name.toLowerCase());
  return false;
}

function collectNumericVars(program: Program): Set<string> {
  const numeric = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && isNumericExpr(node.value)) {
      numeric.add(node.target.name);
    }
  });
  return numeric;
}

function collectPlusOperands(expr: Expression, out: Expression[]): void {
  if (expr.kind === "Binary" && expr.operator === "+") {
    collectPlusOperands(expr.left, out);
    out.push(expr.right);
  } else {
    out.push(expr);
  }
}

function isLikelyNumericAddition(expr: Expression, targetName: string, numericVars: ReadonlySet<string>): boolean {
  if (numericVars.has(targetName)) return true;
  const operands: Expression[] = [];
  collectPlusOperands(expr, operands);
  const appended = operands.slice(1);
  if (appended.some((op) => op.kind === "String")) return false;
  return appended.every((op) => isNumericExpr(op) || (op.kind === "Identifier" && numericVars.has(op.name)));
}

export function findLoopStringConcats(program: Program): LoopStringConcat[] {
  const results: LoopStringConcat[] = [];
  const numericVars = collectNumericVars(program);

  function visit(node: AstNode, loop: ForStatement | WhileStatement | null): void {
    const currentLoop = node.kind === "For" || node.kind === "While" ? node : loop;
    if (currentLoop !== null && node.kind === "Assign" && node.target.kind === "Identifier") {
      const rhs = extractAppendedSpan(node.value, node.target.name);
      if (rhs !== null && !isLikelyNumericAddition(node.value, node.target.name, numericVars)) {
        results.push({
          target: node.target.name,
          start: node.start,
          end: node.end,
          loopStart: currentLoop.start,
          loopEnd: currentLoop.end,
          rhsStart: rhs.start,
          rhsEnd: rhs.end,
        });
      }
    }
    for (const child of childrenOf(node)) visit(child, currentLoop);
  }

  visit(program, null);
  return results;
}

function lineIndentAt(source: string, offset: number): string {
  const lineStart = source.lastIndexOf("\n", offset - 1) + 1;
  const match = /^[ \t]*/.exec(source.slice(lineStart, offset));
  return match !== null ? match[0] : "";
}

function statementEndWithSemicolon(source: string, end: number): number {
  let idx = end;
  while (idx < source.length && (source[idx] === " " || source[idx] === "\t")) idx++;
  return source[idx] === ";" ? idx + 1 : end;
}

/** Converts `x = x + <rhs>;` inside a loop into `sbappend(x_sb, <rhs>);` plus initializer/finalizer when safe. */
export function convertAssignToStringBuilder(source: string, assignStart: number, assignEnd: number): string | null {
  const program = parse(source).program;
  const match = findLoopStringConcats(program).find((c) => c.start === assignStart && c.end === assignEnd);
  if (match === undefined) return null;

  const sbVar = `${match.target}_sb`;
  const rhsText = source.slice(match.rhsStart, match.rhsEnd);
  const fullEnd = statementEndWithSemicolon(source, match.end);
  const assignReplacement = `sbappend(${sbVar}, ${rhsText});`;

  // Look for an empty-string initializer `target = "";` before the loop.
  let initAssign: AssignStatement | null = null;
  walk(program, (node) => {
    if (
      node.kind === "Assign" &&
      node.end <= match.loopStart &&
      node.target.kind === "Identifier" &&
      node.target.name === match.target &&
      node.value.kind === "String" &&
      node.value.value === ""
    ) {
      initAssign = node;
    }
  });

  if (initAssign !== null) {
    const initEnd = statementEndWithSemicolon(source, (initAssign as AssignStatement).end);
    const loopIndent = lineIndentAt(source, match.loopStart);
    const edits: { start: number; end: number; text: string }[] = [
      { start: (initAssign as AssignStatement).start, end: initEnd, text: `${sbVar} = stringbuilder();` },
      { start: match.start, end: fullEnd, text: assignReplacement },
      { start: match.loopEnd, end: match.loopEnd, text: `\n${loopIndent}${match.target} = sbtostring(${sbVar});` },
    ];
    edits.sort((a, b) => b.start - a.start);
    let out = source;
    for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    return out;
  }

  return (
    source.slice(0, match.start) +
    `${assignReplacement} // TODO: initialize ${sbVar} = stringbuilder(); before loop and ${match.target} = sbtostring(${sbVar}); after loop` +
    source.slice(fullEnd)
  );
}

/** Comments out all lines overlapping `[start, end)`. */
export function commentOutSpan(source: string, start: number, end: number): string {
  const lineStart = source.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const lineEndIdx = source.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? source.length : lineEndIdx;
  const block = source.slice(lineStart, lineEnd);
  const commented = block
    .split("\n")
    .map((line) => line.replace(/^([ \t]*)(?!\/\/)(.+)$/, "$1// $2"))
    .join("\n");
  return source.slice(0, lineStart) + commented + source.slice(lineEnd);
}

/** Comments out every `print` statement in `source` and returns the updated text + count. */
export function commentAllPrintStatements(source: string): { text: string; count: number } {
  const program = parse(source).program;
  const prints: { start: number; end: number }[] = [];
  walk(program, (node) => {
    if (node.kind === "Print") prints.push({ start: node.start, end: node.end });
  });
  prints.sort((a, b) => b.start - a.start);
  let text = source;
  for (const p of prints) text = commentOutSpan(text, p.start, p.end);
  return { text, count: prints.length };
}
