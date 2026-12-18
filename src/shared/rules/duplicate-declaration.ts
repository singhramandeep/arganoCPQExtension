// Warns when a variable is given a new object (dict, json, jsonarray or stringbuilder) before the object it held was used.
// BML has no declaration keyword, so a declaration is one of those calls assigned to a name. Assigning plain values is
// never a declaration, and the two branches of one if/else are never flagged against each other: only one of them runs.
// The walk follows statement order and merges the paths of if and loops, so a warning means "unused on some path". Pure.

import { readIdentifiersIn } from "../analysis.ts";
import type { AstNode } from "../analysis.ts";
import type { AssignStatement, BlockStatement, Expression, Identifier, IfStatement, Statement } from "../ast.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { buildLineStarts, lineOf } from "../lines.ts";
import type { ScriptContext } from "../script-context.ts";

/** The calls that create a new, empty object. */
export const DECLARING_CALLS: ReadonlySet<string> = new Set(["dict", "json", "jsonarray", "stringbuilder"]);

/** A name's object that nothing has read yet. */
interface Declaration {
  statement: AssignStatement;
  creator: string;
}

/** Names that hold an unread declared object on the current path. */
type Pending = Map<string, Declaration>;

interface Sink {
  lineStarts: readonly number[];
  found: Diagnostic[];
}

/** The creator call's name when the value is a declaration, else null. */
function creatorOf(value: Expression): string | null {
  if (value.kind !== "Call" || value.callee.kind !== "Identifier") return null;
  const name = value.callee.name.toLowerCase();
  return DECLARING_CALLS.has(name) ? name : null;
}

/** Every read in these nodes uses its variable, so it is no longer an unread object. */
function markRead(pending: Pending, nodes: readonly AstNode[]): void {
  for (const node of nodes) {
    for (const id of readIdentifiersIn(node)) pending.delete(id.name);
  }
}

/** Replaces `target` with the union of the outcomes: a declaration unread on any path stays pending. */
function merge(target: Pending, outcomes: readonly Pending[]): void {
  target.clear();
  for (const outcome of outcomes) {
    for (const [name, declaration] of outcome) {
      if (!target.has(name)) target.set(name, declaration);
    }
  }
}

function duplicateDiagnostic(target: Identifier, first: Declaration, lineStarts: readonly number[]): Diagnostic {
  const line = lineOf(lineStarts, first.statement.start) + 1;
  return {
    code: "duplicate-declaration",
    severity: "warning",
    message: `'${target.name}' is created again before the ${first.creator}() on line ${line} is used; keep one of them`,
    start: target.start,
    end: target.end,
    data: { name: target.name, line: String(line) },
  };
}

function assignment(statement: AssignStatement, pending: Pending, sink: Sink): void {
  const { target, value } = statement;
  if (target.kind !== "Identifier") {
    markRead(pending, [target, value]);
    return;
  }
  markRead(pending, [value]);
  const creator = creatorOf(value);
  const first = pending.get(target.name);
  if (creator === null) {
    pending.delete(target.name);
    return;
  }
  if (first !== undefined) sink.found.push(duplicateDiagnostic(target, first, sink.lineStarts));
  pending.set(target.name, { statement, creator });
}

function branchOutcome(body: BlockStatement, pending: Pending, sink: Sink): Pending {
  const outcome: Pending = new Map(pending);
  statements(body.body, outcome, sink);
  return outcome;
}

/**
 * A branch runs only after its own condition is evaluated and every earlier condition was false. So each condition
 * is a read on the path that reaches it, and a read in a later elif never clears a declaration an earlier branch uses.
 */
function conditional(statement: IfStatement, pending: Pending, sink: Sink): void {
  const outcomes: Pending[] = [];
  const allFalse: Pending = new Map(pending);
  for (const branch of statement.branches) {
    markRead(allFalse, [branch.condition]);
    outcomes.push(branchOutcome(branch.body, allFalse, sink));
  }
  outcomes.push(statement.alternate === null ? allFalse : branchOutcome(statement.alternate, allFalse, sink));
  merge(pending, outcomes);
}

/** A loop body may run zero times or many, so the state after it merges "skipped" with "ran once". */
function loop(head: readonly AstNode[], binding: string | null, body: BlockStatement, pending: Pending, sink: Sink): void {
  markRead(pending, head);
  if (binding !== null) pending.delete(binding);
  const skipped: Pending = new Map(pending);
  merge(pending, [skipped, branchOutcome(body, pending, sink)]);
}

function statement(node: Statement, pending: Pending, sink: Sink): void {
  switch (node.kind) {
    case "Assign":
      assignment(node, pending, sink);
      return;
    case "ExpressionStatement":
    case "Print":
      markRead(pending, [node.expression]);
      return;
    case "Return":
      markRead(pending, node.value === null ? [] : [node.value]);
      return;
    case "Block":
      statements(node.body, pending, sink);
      return;
    case "If":
      conditional(node, pending, sink);
      return;
    case "For":
      loop([node.iterable], node.variable.name !== "" ? node.variable.name : null, node.body, pending, sink);
      return;
    case "While":
      loop([node.condition], null, node.body, pending, sink);
      return;
    default:
      return;
  }
}

function statements(body: readonly Statement[], pending: Pending, sink: Sink): void {
  for (const node of body) statement(node, pending, sink);
}

export function duplicateDeclarationRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.standards.duplicateDeclaration) return [];
  const sink: Sink = { lineStarts: buildLineStarts(ctx.source), found: [] };
  statements(ctx.program.body, new Map(), sink);
  return sink.found;
}
