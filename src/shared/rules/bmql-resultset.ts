// Diagnostic rule: checks bmql("SELECT ...") columns against get*(record, "col") calls inside `for record in rcrd`.
// - Error (`bmql-get-unselected-column`): get*() fetches a column not in the SELECT list.
// - Warning (`bmql-duplicate-column`): duplicate column in SELECT, or same column fetched twice on one flow in the loop.
// - Warning (`bmql-unused-select-column`): column in SELECT is never fetched inside the loop.
// Matching is case-insensitive; SELECT *, dynamic queries, and dynamic get() keys are skipped silently. Pure.

import { childrenOf } from "../analysis.ts";
import type { AstNode } from "../analysis.ts";
import type { CallExpression, ForStatement, IfStatement, Program, Statement } from "../ast.ts";
import { parseBmqlQuery } from "../bmql.ts";
import type { BmqlSpan } from "../bmql.ts";
import type { Diagnostic } from "../diagnostics.ts";
import type { ScriptContext } from "../script-context.ts";

export const RECORD_GETTERS: ReadonlySet<string> = new Set(["get", "getfloat", "getint", "getdate", "getcurrency"]);

interface RecordsetInfo {
  columns: BmqlSpan[];
  lowerSet: Set<string>;
  contentStart: number;
  used: Set<string>;
  hasLoop: boolean;
  dynamicGet: boolean;
  /** Every `for` loop that iterates this recordset. */
  loops: ForStatement[];
}

/** A `for` loop over a static BMQL recordset, with the SELECT columns its `get()` calls may fetch. */
export interface ResultsetLoop {
  variable: string;
  columns: string[];
  bodyStart: number;
  bodyEnd: number;
}

function isStaticBmqlCall(expr: AstNode): { sql: string; contentStart: number } | null {
  if (expr.kind !== "Call" || expr.callee.kind !== "Identifier") return null;
  if (expr.callee.name.toLowerCase() !== "bmql" || expr.args.length === 0) return null;
  const first = expr.args[0];
  if (first.kind !== "String") return null;
  return { sql: first.value, contentStart: first.start + 1 };
}

function recordBmqlAssign(
  name: string,
  call: { sql: string; contentStart: number },
  active: Map<string, RecordsetInfo>,
  all: RecordsetInfo[],
  out: Diagnostic[],
): void {
  const parsed = parseBmqlQuery(call.sql);
  if (parsed === null || parsed.selectColumns.length === 0) {
    active.delete(name);
    return;
  }
  const seen = new Set<string>();
  const uniqueCols: BmqlSpan[] = [];
  for (const col of parsed.selectColumns) {
    const lower = col.name.toLowerCase();
    if (seen.has(lower)) {
      out.push({
        code: "bmql-duplicate-column",
        severity: "warning",
        message: `Column "${col.name}" is listed more than once in the BMQL SELECT clause.`,
        start: call.contentStart + col.start,
        end: call.contentStart + col.end,
      });
    } else {
      seen.add(lower);
      uniqueCols.push(col);
    }
  }
  const info: RecordsetInfo = { columns: uniqueCols, lowerSet: seen, contentStart: call.contentStart, used: new Set(), hasLoop: false, dynamicGet: false, loops: [] };
  active.set(name, info);
  all.push(info);
}

function checkGetterCall(call: CallExpression, recordVar: string, info: RecordsetInfo, seenInFlow: Set<string>, out: Diagnostic[]): void {
  if (call.callee.kind !== "Identifier" || !RECORD_GETTERS.has(call.callee.name.toLowerCase())) return;
  if (call.args.length < 2) return;
  const [recArg, keyArg] = call.args;
  if (recArg.kind !== "Identifier" || recArg.name !== recordVar) return;
  if (keyArg.kind !== "String") {
    info.dynamicGet = true;
    return;
  }
  const lower = keyArg.value.toLowerCase();
  if (!info.lowerSet.has(lower)) {
    out.push({
      code: "bmql-get-unselected-column",
      severity: "error",
      message: `Column "${keyArg.value}" was not selected in the BMQL query for "${recordVar}".`,
      start: keyArg.start,
      end: keyArg.end,
    });
    return;
  }
  info.used.add(lower);
  if (seenInFlow.has(lower)) {
    out.push({
      code: "bmql-duplicate-column",
      severity: "warning",
      message: `Column "${keyArg.value}" is fetched more than once from "${recordVar}" in this loop; reuse the variable or check the column name.`,
      start: keyArg.start,
      end: keyArg.end,
    });
  } else {
    seenInFlow.add(lower);
  }
}

function walkExprForGetters(node: AstNode, recordVar: string, info: RecordsetInfo, seenInFlow: Set<string>, out: Diagnostic[]): void {
  if (node.kind === "Call") checkGetterCall(node, recordVar, info, seenInFlow, out);
  for (const child of childrenOf(node)) walkExprForGetters(child, recordVar, info, seenInFlow, out);
}

function walkLoopStatements(stmts: readonly Statement[], recordVar: string, info: RecordsetInfo, seenInFlow: Set<string>, out: Diagnostic[]): void {
  for (const stmt of stmts) {
    if (stmt.kind === "If") {
      walkLoopIf(stmt, recordVar, info, seenInFlow, out);
    } else if (stmt.kind === "Block") {
      walkLoopStatements(stmt.body, recordVar, info, seenInFlow, out);
    } else if (stmt.kind === "For") {
      walkExprForGetters(stmt.iterable, recordVar, info, seenInFlow, out);
      if (stmt.variable.name !== recordVar) walkLoopStatements(stmt.body.body, recordVar, info, new Set(seenInFlow), out);
    } else if (stmt.kind === "While") {
      walkExprForGetters(stmt.condition, recordVar, info, seenInFlow, out);
      walkLoopStatements(stmt.body.body, recordVar, info, new Set(seenInFlow), out);
    } else {
      walkExprForGetters(stmt, recordVar, info, seenInFlow, out);
    }
  }
}

function walkLoopIf(node: IfStatement, recordVar: string, info: RecordsetInfo, seenInFlow: Set<string>, out: Diagnostic[]): void {
  const outcomes: Set<string>[] = [];
  for (const branch of node.branches) {
    walkExprForGetters(branch.condition, recordVar, info, seenInFlow, out);
    const branchSeen = new Set(seenInFlow);
    walkLoopStatements(branch.body.body, recordVar, info, branchSeen, out);
    outcomes.push(branchSeen);
  }
  if (node.alternate !== null) {
    const altSeen = new Set(seenInFlow);
    walkLoopStatements(node.alternate.body, recordVar, info, altSeen, out);
    outcomes.push(altSeen);
  }
  // Only columns fetched on EVERY branch are guaranteed already fetched after the if/else.
  if (node.alternate !== null && outcomes.length > 0) {
    for (const col of outcomes[0]) {
      if (outcomes.every((s) => s.has(col))) seenInFlow.add(col);
    }
  }
}

function walkTopStatements(stmts: readonly Statement[], active: Map<string, RecordsetInfo>, all: RecordsetInfo[], out: Diagnostic[]): void {
  for (const stmt of stmts) {
    if (stmt.kind === "Assign" && stmt.target.kind === "Identifier") {
      const bmql = isStaticBmqlCall(stmt.value);
      if (bmql !== null) recordBmqlAssign(stmt.target.name, bmql, active, all, out);
      else active.delete(stmt.target.name);
    } else if (stmt.kind === "For") {
      checkForLoop(stmt, active, all, out);
    } else if (stmt.kind === "If") {
      for (const b of stmt.branches) walkTopStatements(b.body.body, new Map(active), all, out);
      if (stmt.alternate !== null) walkTopStatements(stmt.alternate.body, new Map(active), all, out);
    } else if (stmt.kind === "Block") {
      walkTopStatements(stmt.body, active, all, out);
    } else if (stmt.kind === "While") {
      walkTopStatements(stmt.body.body, new Map(active), all, out);
    }
  }
}

function checkForLoop(node: ForStatement, active: Map<string, RecordsetInfo>, all: RecordsetInfo[], out: Diagnostic[]): void {
  if (node.iterable.kind === "Identifier" && node.variable.name !== "") {
    const info = active.get(node.iterable.name);
    if (info !== undefined) {
      info.hasLoop = true;
      info.loops.push(node);
      walkLoopStatements(node.body.body, node.variable.name, info, new Set(), out);
    }
  }
  walkTopStatements(node.body.body, new Map(active), all, out);
}

function analyseResultsets(program: Program): { all: RecordsetInfo[]; out: Diagnostic[] } {
  const all: RecordsetInfo[] = [];
  const out: Diagnostic[] = [];
  walkTopStatements(program.body, new Map<string, RecordsetInfo>(), all, out);
  return { all, out };
}

/** Every `for` loop over a static BMQL recordset, with the SELECT columns (in SELECT order, duplicates removed). Pure. */
export function resultsetLoops(program: Program): ResultsetLoop[] {
  return analyseResultsets(program).all.flatMap((info) =>
    info.loops.map((loop) => ({
      variable: loop.variable.name,
      columns: info.columns.map((col) => col.name),
      bodyStart: loop.body.start,
      bodyEnd: loop.body.end,
    })),
  );
}

/**
 * Every static query that is assigned to a variable, by the offset of its text. `areReadsKnown` is false when no loop over
 * the records is found, or when a column name in that loop comes from a variable. Pure.
 */
export function resultsetQueries(program: Program): { contentStart: number; areReadsKnown: boolean }[] {
  return analyseResultsets(program).all.map(({ contentStart, hasLoop, dynamicGet }) => ({ contentStart, areReadsKnown: hasLoop && !dynamicGet }));
}

export function bmqlResultsetRule(ctx: ScriptContext): Diagnostic[] {
  const { all, out } = analyseResultsets(ctx.program);

  for (const info of all) {
    if (!info.hasLoop || info.dynamicGet) continue;
    for (const col of info.columns) {
      if (!info.used.has(col.name.toLowerCase())) {
        out.push({
          code: "bmql-unused-select-column",
          severity: "warning",
          message: `Column "${col.name}" is selected in BMQL but never fetched in the loop; remove it from SELECT or fetch it with get().`,
          start: info.contentStart + col.start,
          end: info.contentStart + col.end,
        });
      }
    }
  }

  return out;
}
