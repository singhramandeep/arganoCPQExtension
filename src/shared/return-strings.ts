// Commerce return strings: `"1~<attr>~<value>|"` sets a header attribute and `"<n>~<attr>~..."` (n >= 2) or
// `sbappend(retVal, l._document_number, "~<attr>~...")` sets a line attribute. Diagnostics, semantic tokens and
// hover all read writes from here so they agree on scope and on the exact offsets of the attribute name.

import { walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { CallExpression, Expression, Program, Statement, StringLiteral } from "./ast.ts";

export type ReturnStringScope = "header" | "line";

export interface ReturnStringWrite {
  scope: ReturnStringScope;
  name: string;
  /** Span of the attribute name inside the string literal (quote, document number and tildes excluded). */
  start: number;
  end: number;
}

const NUMBERED_PREFIX = /^(\d+)~([A-Za-z_][A-Za-z0-9_]*)~/;
const LINE_NAME_PREFIX = /^~([A-Za-z_][A-Za-z0-9_]*)~/;

/** The attribute list (in the Meta file and attributes.json) that a return-string scope writes to. */
export function attributeListOf(scope: ReturnStringScope): "mainDocAttributes" | "subDocAttributes" {
  return scope === "header" ? "mainDocAttributes" : "subDocAttributes";
}

/** The scope a document number writes to: `1` is the header, `2` and up are line documents. */
export function scopeOfDocumentNumber(value: number): ReturnStringScope | null {
  if (value === 1) return "header";
  return Number.isInteger(value) && value >= 2 ? "line" : null;
}

function scopeOfDocumentArgument(expr: Expression): ReturnStringScope | null {
  if (expr.kind === "Member" && expr.property.name === "_document_number") return "line";
  if (expr.kind === "Number") return scopeOfDocumentNumber(expr.value);
  return null;
}

/** The string literal that starts an expression, for `"a" + x + "b"` the first operand. */
function leadingString(expr: Expression): StringLiteral | null {
  if (expr.kind === "String") return expr;
  if (expr.kind === "Binary" && expr.operator === "+") return leadingString(expr.left);
  return null;
}

function numberedWrite(literal: StringLiteral): ReturnStringWrite | null {
  const match = NUMBERED_PREFIX.exec(literal.value);
  if (match === null) return null;
  const scope = scopeOfDocumentNumber(Number(match[1]));
  if (scope === null) return null;
  const start = literal.start + 1 + match[1].length + 1;
  return { scope, name: match[2], start, end: start + match[2].length };
}

function isSbappend(call: CallExpression): boolean {
  return call.callee.kind === "Identifier" && call.callee.name.toLowerCase() === "sbappend";
}

/** `sbappend(retVal, <docNumber>, "~<attr>~...")`: the document number is the argument before the string. */
function lineNameWrite(call: CallExpression, index: number): ReturnStringWrite | null {
  if (index === 0) return null;
  const scope = scopeOfDocumentArgument(call.args[index - 1]);
  const literal = leadingString(call.args[index]);
  if (scope === null || literal === null) return null;
  const match = LINE_NAME_PREFIX.exec(literal.value);
  if (match === null) return null;
  const start = literal.start + 2;
  return { scope, name: match[1], start, end: start + match[1].length };
}

/** Every attribute write made through a return string, in source order. */
export function returnStringWrites(program: Program): ReturnStringWrite[] {
  const writes: ReturnStringWrite[] = [];
  walk(program, (node) => {
    if (node.kind === "String") {
      const write = numberedWrite(node);
      if (write !== null) writes.push(write);
    } else if (node.kind === "Call" && isSbappend(node)) {
      node.args.forEach((_, index) => {
        const write = lineNameWrite(node, index);
        if (write !== null) writes.push(write);
      });
    }
  });
  return writes.sort((a, b) => a.start - b.start);
}

const SIMPLE_STATEMENTS: ReadonlySet<AstNode["kind"]> = new Set(["Assign", "ExpressionStatement", "Print", "Return"]);

/**
 * The statements with return-string text in which `returnStringWrites` may miss a write, because the attribute name or the
 * document number is not in one string: `"1~" + name + "~"`. Any `~` that is not part of a known write counts.
 */
export function uncertainReturnStrings(program: Program): { start: number; end: number }[] {
  const writes = returnStringWrites(program);
  const statements: Statement[] = [];
  const found = new Set<Statement>();
  walk(program, (node, parent) => {
    if (SIMPLE_STATEMENTS.has(node.kind)) statements.push(node as Statement);
    // An argument of another call is not return-string text, such as the separator of split(text, "~").
    if (node.kind !== "String" || (parent?.kind === "Call" && !isSbappend(parent))) return;
    const write = writes.find((w) => node.start < w.start && w.end < node.end);
    // After a known write, a next record starts with `|`.
    const isCertain = write === undefined ? !node.value.includes("~") : !/\|.*~/s.test(node.value);
    const statement = isCertain ? undefined : statements.filter((s) => s.start <= node.start && node.end <= s.end).at(-1);
    if (statement !== undefined) found.add(statement);
  });
  return [...found];
}

/** The return-string write whose attribute name covers `offset`, if any. */
export function returnStringWriteAt(program: Program, offset: number): ReturnStringWrite | undefined {
  return returnStringWrites(program).find((w) => w.start <= offset && offset <= w.end);
}

interface StatementSlot {
  start: number;
  end: number;
  list: Statement[];
}

/** Every statement with the statement list (program or block body) that holds it. */
function statementSlots(program: Program): StatementSlot[] {
  const slots: StatementSlot[] = [];
  walk(program, (node: AstNode) => {
    if (node.kind !== "Program" && node.kind !== "Block") return;
    for (const statement of node.body) slots.push({ start: statement.start, end: statement.end, list: node.body });
  });
  return slots;
}

/** Writes grouped by the statement list they run in: a write inside an `if` branch belongs to that branch's block. */
function writesByFlow(program: Program): ReturnStringWrite[][] {
  const slots = statementSlots(program);
  const groups = new Map<Statement[], ReturnStringWrite[]>();
  for (const write of returnStringWrites(program)) {
    const owner = innermostSlot(slots, write);
    if (owner === undefined) continue;
    groups.set(owner.list, [...(groups.get(owner.list) ?? []), write]);
  }
  return [...groups.values()];
}

function innermostSlot(slots: StatementSlot[], write: ReturnStringWrite): StatementSlot | undefined {
  let best: StatementSlot | undefined;
  for (const slot of slots) {
    if (slot.start > write.start || write.end > slot.end) continue;
    if (best === undefined || slot.end - slot.start < best.end - best.start) best = slot;
  }
  return best;
}

/**
 * Writes that a later write to the same attribute and scope in the same flow replaces; only the last set takes effect.
 * `if`/`elif`/`else` branches are separate flows, so setting one attribute in several branches is not reported.
 */
export function overwrittenReturnStringWrites(program: Program): ReturnStringWrite[] {
  const overwritten: ReturnStringWrite[] = [];
  for (const flow of writesByFlow(program)) {
    const lastByKey = new Map<string, ReturnStringWrite>();
    for (const write of flow) lastByKey.set(`${write.scope}:${write.name}`, write);
    for (const write of flow) {
      if (lastByKey.get(`${write.scope}:${write.name}`) !== write) overwritten.push(write);
    }
  }
  return overwritten.sort((a, b) => a.start - b.start);
}
