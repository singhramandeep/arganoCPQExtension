// Warns when a variable is given a new object (dict, json, jsonarray or stringbuilder) before the object it held was used.
// BML has no declaration keyword, so a declaration is one of those calls assigned to a name. Assigning plain values is
// never a declaration, and the two branches of one if/else are never flagged against each other: only one of them runs.
// The walk follows statement order and merges the paths of if and loops, so a warning means "unused on some path".
// This file also decides whether the first declaration can be deleted; the quick fix only does it. Pure.

import { freeName, readIdentifiersIn, variablesInText, walk } from "../analysis.ts";
import type { AstNode } from "../analysis.ts";
import type { AssignStatement, BlockStatement, Expression, Identifier, IfStatement, Statement } from "../ast.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { removalData } from "../duplicate-declaration-fix.ts";
import { buildLineStarts, lineOf } from "../lines.ts";
import type { ScriptContext } from "../script-context.ts";

/** The calls that create a new, empty object. */
export const DECLARING_CALLS: ReadonlySet<string> = new Set(["dict", "json", "jsonarray", "stringbuilder"]);

/** The call that creates the object. */
interface Creator {
  name: string;
  args: readonly Expression[];
}

/** A name's object that nothing has read yet. */
interface Declaration {
  statement: AssignStatement;
  creator: Creator;
  /** The list of statements that holds it. */
  list: readonly Statement[];
}

/** Names that hold an unread declared object on the current path. */
type Pending = Map<string, Declaration>;

interface Sink {
  ctx: ScriptContext;
  lineStarts: readonly number[];
  found: Diagnostic[];
}

/** The creator call when the value is a declaration, else null. */
function creatorOf(value: Expression): Creator | null {
  if (value.kind !== "Call" || value.callee.kind !== "Identifier") return null;
  const name = value.callee.name.toLowerCase();
  return DECLARING_CALLS.has(name) ? { name, args: value.args } : null;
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

const LITERALS: ReadonlySet<Expression["kind"]> = new Set(["Number", "String", "Boolean", "Null"]);

/** True for a query whose whole text is not in the call. That text can be made anywhere, so it can name any variable. */
function isQueryFromElsewhere(node: AstNode): boolean {
  return node.kind === "Call" && node.callee.kind === "Identifier" && node.callee.name.toLowerCase() === "bmql" && node.args[0]?.kind !== "String";
}

/** True when the node names the variable, or may name it, in any way but a plain assignment. Upper and lower case are not told apart here. */
function mayRead(node: AstNode, name: string): boolean {
  const wanted = name.toLowerCase();
  let found = readIdentifiersIn(node).some((id) => id.name.toLowerCase() === wanted);
  walk(node, (child) => {
    if (child.kind === "String" && variablesInText(child.value).some((used) => used.toLowerCase() === wanted)) found = true;
    if (isQueryFromElsewhere(child)) found = true;
  });
  return found;
}

/** True when the node can end the loop, its current round or the script. */
function mayLeave(node: AstNode): boolean {
  let found = false;
  walk(node, (child) => {
    if (child.kind === "Break" || child.kind === "Continue" || child.kind === "Return") found = true;
    if (child.kind === "Call" && child.callee.kind === "Identifier" && child.callee.name.toLowerCase() === "throwerror") found = true;
  });
  return found;
}

/** Deleting code must be certain to change nothing, so every doubt means false. */
function canRemoveFirst(first: Declaration, second: AssignStatement, name: string, list: readonly Statement[], ctx: ScriptContext): boolean {
  if (first.list !== list || !first.creator.args.every((arg) => LITERALS.has(arg.kind))) return false;
  // After a syntax error the tree is a guess. A comment inside the statement would be deleted with it.
  if (ctx.parsed.diagnostics.some((d) => d.code === "syntax")) return false;
  if (ctx.parsed.comments.some((c) => c.start < first.statement.end && c.end > first.statement.start)) return false;
  const between: AstNode[] = [...list.slice(list.indexOf(first.statement) + 1, list.indexOf(second)), second.value];
  return !between.some((node) => mayRead(node, name) || mayLeave(node));
}

function duplicateDiagnostic(target: Identifier, first: Declaration, removable: boolean, { ctx, lineStarts }: Sink): Diagnostic {
  const line = lineOf(lineStarts, first.statement.start) + 1;
  return {
    code: "duplicate-declaration",
    severity: "warning",
    message: `'${target.name}' is created again before the ${first.creator.name}() on line ${line} is used; keep one of them, or give the second one its own name, such as '${freeName(ctx.program, target.name)}'`,
    start: target.start,
    end: target.end,
    data: { name: target.name, line: String(line), ...(removable ? removalData(ctx.source, first.statement) : {}) },
  };
}

function assignment(statement: AssignStatement, list: readonly Statement[], pending: Pending, sink: Sink): void {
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
  if (first !== undefined) {
    const removable = canRemoveFirst(first, statement, target.name, list, sink.ctx);
    sink.found.push(duplicateDiagnostic(target, first, removable, sink));
  }
  pending.set(target.name, { statement, creator, list });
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

function statement(node: Statement, list: readonly Statement[], pending: Pending, sink: Sink): void {
  switch (node.kind) {
    case "Assign":
      assignment(node, list, pending, sink);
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
  for (const node of body) statement(node, body, pending, sink);
}

export function duplicateDeclarationRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.standards.duplicateDeclaration) return [];
  const sink: Sink = { ctx, lineStarts: buildLineStarts(ctx.source), found: [] };
  statements(ctx.program.body, new Map(), sink);
  return sink.found;
}
