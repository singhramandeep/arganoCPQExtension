// Pure source-code transforms for BML quick fixes and bulk refactoring commands.

import { childrenOf, readIdentifiers, walk } from "./analysis.ts";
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
  const end = expr.right.end;
  let current: Expression = expr;
  let firstRightStart = expr.right.start;
  while (current.kind === "Binary" && current.operator === "+") {
    firstRightStart = current.right.start;
    if (current.left.kind === "Identifier" && current.left.name === targetName) {
      return { start: firstRightStart, end };
    }
    current = current.left;
  }
  return null;
}

const NUMERIC_CALLS = new Set(["atoi", "atof", "integer", "float", "sizeofarray", "len", "abs", "round", "floor", "ceil"]);

function isNumericExpr(expr: Expression): boolean {
  let current = expr;
  while (current.kind === "Unary" && (current.operator === "-" || current.operator === "+")) {
    current = current.operand;
  }
  if (current.kind === "Number") return true;
  if (current.kind === "Call" && current.callee.kind === "Identifier") return NUMERIC_CALLS.has(current.callee.name.toLowerCase());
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
  const rightStack: Expression[] = [];
  let current: Expression = expr;
  while (current.kind === "Binary" && current.operator === "+") {
    rightStack.push(current.right);
    current = current.left;
  }
  out.push(current);
  for (let i = rightStack.length - 1; i >= 0; i--) out.push(rightStack[i]);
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
  const stack: { node: AstNode; loop: ForStatement | WhileStatement | null }[] = [{ node: program, loop: null }];

  while (stack.length > 0) {
    const { node, loop } = stack.pop()!;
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
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i], loop: currentLoop });
  }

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

export type StringConcatSiteKind = "oneshot" | "accumulator" | "return";

export interface StringConcatSite {
  kind: StringConcatSiteKind;
  start: number;
  end: number;
  target?: string;
  expr: Expression;
}

function isStringCtorCall(expr: Expression): boolean {
  return (
    expr.kind === "Call" &&
    expr.callee.kind === "Identifier" &&
    (expr.callee.name.toLowerCase() === "string" || expr.callee.name.toLowerCase() === "sbtostring")
  );
}

/** True when `expr` is a `+` chain with a string signal and at least one identifier. */
export function isStringyPlusExpression(expr: Expression): boolean {
  if (expr.kind !== "Binary" || expr.operator !== "+") return false;
  const ops: Expression[] = [];
  collectPlusOperands(expr, ops);
  const hasStringSignal = ops.some((op) => op.kind === "String" || isStringCtorCall(op));
  const hasIdentifier = ops.some((op) => op.kind === "Identifier");
  return hasStringSignal && hasIdentifier;
}

function operandNeedsStringWrap(expr: Expression, numericVars: ReadonlySet<string>): boolean {
  if (expr.kind === "Identifier") return numericVars.has(expr.name);
  return isNumericExpr(expr);
}

function formatSbappendArgs(source: string, expr: Expression, numericVars: ReadonlySet<string>): string {
  const ops: Expression[] = [];
  collectPlusOperands(expr, ops);
  return ops
    .map((op) => {
      const text = source.slice(op.start, op.end);
      return operandNeedsStringWrap(op, numericVars) ? `string(${text})` : text;
    })
    .join(", ");
}

function collectIdentifierNames(program: Program): Set<string> {
  const names = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "Identifier") names.add(node.name);
  });
  return names;
}

function allocateSbName(base: string, used: Set<string>): string {
  const primary = `${base}_sb`;
  if (!used.has(primary)) {
    used.add(primary);
    return primary;
  }
  let n = 2;
  while (used.has(`${base}_sb${n}`)) n++;
  const name = `${base}_sb${n}`;
  used.add(name);
  return name;
}

/** Assignments and returns whose value is a convertible string `+` chain (not conditions). */
export function findStringConcatSites(program: Program): StringConcatSite[] {
  const results: StringConcatSite[] = [];
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && isStringyPlusExpression(node.value)) {
      const acc = extractAppendedSpan(node.value, node.target.name);
      results.push({
        kind: acc !== null ? "accumulator" : "oneshot",
        start: node.start,
        end: node.end,
        target: node.target.name,
        expr: node.value,
      });
      return;
    }
    if (node.kind === "Return" && node.value !== null && isStringyPlusExpression(node.value)) {
      results.push({ kind: "return", start: node.start, end: node.end, expr: node.value });
    }
  });
  return results;
}

/** `x = x + "..."` string appends that sit outside every loop (loop appends have their own finder). */
export function findAppendsOutsideLoops(program: Program): StringConcatSite[] {
  const loops: { start: number; end: number }[] = [];
  walk(program, (node) => {
    if (node.kind === "For" || node.kind === "While") loops.push({ start: node.start, end: node.end });
  });
  return findStringConcatSites(program).filter(
    (site) => site.kind === "accumulator" && !loops.some((loop) => site.start >= loop.start && site.end <= loop.end),
  );
}

function applyStringConcatSite(source: string, program: Program, site: StringConcatSite): string {
  const used = collectIdentifierNames(program);
  const numericVars = collectNumericVars(program);
  const indent = lineIndentAt(source, site.start);
  const fullEnd = statementEndWithSemicolon(source, site.end);
  const args = formatSbappendArgs(source, site.expr, numericVars);

  if (site.kind === "return") {
    const sbVar = allocateSbName("result", used);
    const block = `${sbVar} = stringbuilder();\n${indent}sbappend(${sbVar}, ${args});\n${indent}return sbtostring(${sbVar});`;
    return source.slice(0, site.start) + block + source.slice(fullEnd);
  }

  const target = site.target ?? "result";
  const sbVar = allocateSbName(target, used);
  const block = `${sbVar} = stringbuilder();\n${indent}sbappend(${sbVar}, ${args});\n${indent}${target} = sbtostring(${sbVar});`;
  return source.slice(0, site.start) + block + source.slice(fullEnd);
}

/** Prefer a site containing `offset`; otherwise the nearest site on the same line (empty-cursor expand). */
function siteAtOffset<T extends { start: number; end: number }>(sites: readonly T[], source: string, offset: number): T | undefined {
  const containing = sites.find((s) => offset >= s.start && offset <= s.end);
  if (containing !== undefined) return containing;
  const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  const lineEndIdx = source.indexOf("\n", offset);
  const lineEnd = lineEndIdx === -1 ? source.length : lineEndIdx;
  return sites.find((s) => s.start >= lineStart && s.start <= lineEnd && s.end <= lineEnd + 1);
}

/** Converts the string-concat assignment/return containing `offset`, or null if none. */
export function convertStringConcatAt(source: string, offset: number): string | null {
  const program = parse(source).program;
  const loopHit = siteAtOffset(findLoopStringConcats(program), source, offset);
  if (loopHit !== undefined) {
    return convertAssignToStringBuilder(source, loopHit.start, loopHit.end);
  }
  const site = siteAtOffset(findStringConcatSites(program), source, offset);
  if (site === undefined) return null;
  return applyStringConcatSite(source, program, site);
}

/** Rewrites every convertible string concat in the file. */
export function convertAllStringConcats(source: string): { text: string; count: number } {
  let text = source;
  let count = 0;

  for (;;) {
    const program = parse(text).program;
    const loops = findLoopStringConcats(program);
    if (loops.length === 0) break;
    const first = [...loops].sort((a, b) => b.start - a.start)[0];
    const next = convertAssignToStringBuilder(text, first.start, first.end);
    if (next === null || next === text) break;
    text = next;
    count++;
  }

  for (;;) {
    const program = parse(text).program;
    const sites = findStringConcatSites(program);
    if (sites.length === 0) break;
    const first = [...sites].sort((a, b) => b.start - a.start)[0];
    const next = applyStringConcatSite(text, program, first);
    if (next === text) break;
    text = next;
    count++;
  }

  return { text, count };
}

/** True when `offset` sits on a convertible string-concat site (for menu visibility). */
export function canConvertStringConcatAt(source: string, offset: number): boolean {
  const program = parse(source).program;
  if (siteAtOffset(findLoopStringConcats(program), source, offset) !== undefined) return true;
  return siteAtOffset(findStringConcatSites(program), source, offset) !== undefined;
}

/** True when the file has at least one convertible string-concat site. */
export function hasConvertibleStringConcats(source: string): boolean {
  const program = parse(source).program;
  return findLoopStringConcats(program).length > 0 || findStringConcatSites(program).length > 0;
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

function containsCall(expr: Expression): boolean {
  let found = false;
  walk(expr, (node) => {
    if (node.kind === "Call") found = true;
  });
  return found;
}

/**
 * Comments out assignments to local variables that are never read.
 * Assignments whose right-hand side contains a function call are skipped for side-effect safety and counted in `skippedCalls`.
 */
export function commentUnusedVariables(source: string): { text: string; count: number; skippedCalls: number } {
  const program = parse(source).program;
  const reads = new Set(readIdentifiers(program).map((id) => id.name));
  const spans: { start: number; end: number }[] = [];
  let skippedCalls = 0;
  walk(program, (node) => {
    if (node.kind !== "Assign" || node.target.kind !== "Identifier") return;
    const { name } = node.target;
    if (reads.has(name) || name.startsWith("_")) return;
    if (containsCall(node.value)) {
      skippedCalls++;
      return;
    }
    spans.push({ start: node.start, end: node.end });
  });
  spans.sort((a, b) => b.start - a.start);
  let text = source;
  for (const span of spans) text = commentOutSpan(text, span.start, span.end);
  return { text, count: spans.length, skippedCalls };
}
