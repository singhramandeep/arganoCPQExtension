// The places in one script where a rule could not judge the code, because something it needs is not known there: the
// parameters of a library, a column of a saved table, the text of a query. That it reports nothing there says nothing
// about the code. Rules that cannot judge the whole script are in `rulesNotJudged` (`skipped-checks.ts`).

import { attributeAssignments } from "./rules/attribute-type.ts";
import { expressionTypesIn } from "./value-types.ts";
import { assignedNames, directCalls, libraryCalls, readIdentifiers, walk } from "./analysis.ts";
import type { CallExpression, ForStatement } from "./ast.ts";
import { ATTRIBUTE_LISTS, isSystemAttribute } from "./attribute-lists.ts";
import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import { hasRuntimeWhere } from "./bmql-where.ts";
import { parseBmqlQuery } from "./bmql.ts";
import { lineOf } from "./lines.ts";
import { returnStringWrites, uncertainReturnStrings } from "./return-strings.ts";
import { expressionTypes } from "./return-type.ts";
import { firstUse } from "./rules/attribute-lists.ts";
import { RECORD_GETTERS, resultsetLoops, resultsetQueries } from "./rules/bmql-resultset.ts";
import { declaredIn } from "./rules/return-strings.ts";
import type { ScriptContext } from "./script-context.ts";
import { expectedReturnOf } from "./script-types.ts";

/** Notes that the rules cannot judge the code between two offsets. */
type Note = (place: { start: number; end: number }, ...rules: string[]) => void;

export const TABLE_RULES = ["unknown-data-table", "unknown-data-table-column", "unindexed-where-column"];
const COLUMN_RULES = ["unknown-data-table-column", "unindexed-where-column"];

function noteFunctions(ctx: ScriptContext, note: Note): void {
  for (const call of directCalls(ctx.program)) {
    const fn = ctx.catalog.lookup(call.name);
    if (fn === undefined) note({ start: call.nameStart, end: call.nameEnd }, "wrong-arg-count", "deprecated-function");
    else if (!fn.arityKnown) note({ start: call.nameStart, end: call.nameEnd }, "wrong-arg-count");
  }
}

function noteLibraries(ctx: ScriptContext, note: Note): void {
  for (const call of libraryCalls(ctx.program)) {
    const place = { start: call.start, end: call.nameEnd };
    // Libraries are not looked up for a Loose script.
    if (ctx.entry === undefined) note(place, "unresolved-library", "undeclared-library", "library-arg-count");
    else {
      const target = ctx.index.resolve(ctx.path, call.kind, call.name);
      if (target === undefined) note(place, "undeclared-library");
      if ((target?.meta ?? null) === null) note(place, "library-arg-count");
    }
  }
}

function noteQuery(ctx: ScriptContext, call: CallExpression, note: Note): void {
  const text = call.args[0];
  if (text?.kind !== "String") return note(call, ...TABLE_RULES);
  const contentStart = text.start + 1;
  const sql = ctx.source.slice(contentStart, text.end - 1);
  const query = parseBmqlQuery(sql);
  if (query === null || query.table === null) return note(call, ...TABLE_RULES);
  const table = ctx.index.lookupDataTable(ctx.path, query.table.name);
  if (table === undefined || hasRuntimeWhere(sql)) return note(call, ...COLUMN_RULES);
  if (sql.slice(0, query.table.start).includes("$")) note(call, "unknown-data-table-column");
  for (const { name, start, end } of query.whereColumns) {
    if (ctx.index.lookupDataTableColumn(ctx.path, table.name, name) === undefined) note({ start: contentStart + start, end: contentStart + end }, "unindexed-where-column");
  }
}

/** Queries, and the reads of their records in a loop. */
function noteQueries(ctx: ScriptContext, note: Note): void {
  const queries = resultsetQueries(ctx.program);
  const loops = resultsetLoops(ctx.program);
  const records = new Set<string>();
  const reads: CallExpression[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "For") records.add(node.variable.name);
    if (node.kind !== "Call" || node.callee.kind !== "Identifier") return;
    const name = node.callee.name.toLowerCase();
    if (RECORD_GETTERS.has(name)) reads.push(node);
    if (name !== "bmql") return;
    noteQuery(ctx, node, note);
    const query = queries.find((q) => q.contentStart === (node.args[0]?.start ?? -1) + 1);
    if (query === undefined) note(node, "bmql-duplicate-column");
    if (query?.areReadsKnown !== true) note(node, "bmql-unused-select-column");
  });
  for (const read of reads) {
    const [record, column] = read.args;
    if (record?.kind !== "Identifier" || !records.has(record.name)) continue;
    const isKnown = loops.some((l) => l.variable === record.name && l.bodyStart <= read.start && read.end <= l.bodyEnd);
    if (!isKnown || column?.kind !== "String") note(read, "bmql-get-unselected-column", "bmql-duplicate-column");
  }
}

function noteLoops(ctx: ScriptContext, note: Note): void {
  const typeOf = expressionTypes(ctx.program, ctx.parameters ?? []);
  const loops: ForStatement[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "For") loops.push(node);
  });
  for (const { iterable } of loops) if (typeOf(iterable) === null) note(iterable, "json-array-loop");
}

/** Values whose type is not certain, in a script whose Script type must return a certain one. */
function noteScriptTypeReturns(ctx: ScriptContext, note: Note): void {
  const scriptType = ctx.index.scriptTypeOf(ctx.path);
  if (scriptType === null || expectedReturnOf(scriptType) === null) return;
  const typeOf = expressionTypesIn(ctx);
  walk(ctx.program, (node) => {
    if (node.kind === "Return" && node.value !== null && typeOf(node.value) === null) note(node, "script-type-return");
  });
}

/** Values of an uncertain type that go into a configuration attribute. */
function noteAttributeTypes(ctx: ScriptContext, note: Note): void {
  const typeOf = expressionTypesIn(ctx);
  for (const { statement } of attributeAssignments(ctx)) if (typeOf(statement.value) === null) note(statement, "attribute-type");
}

/** Attribute names that the saved attributes do not have. */
function noteAttributes(ctx: ScriptContext, note: Note): void {
  const known = ctx.index.knownAttributes(ctx.path);
  if (known === undefined) return;
  const isKnown = (name: string): boolean =>
    LINE_ONLY_ATTRIBUTES.has(name) || isSystemAttribute(name, known) || known.mainDoc.has(name) || known.subDoc.has(name) || known.headerNames?.has(name) === true;
  const own = new Set([...assignedNames(ctx.program), ...(ctx.parameterNames ?? [])]);
  for (const id of readIdentifiers(ctx.program)) {
    if (id.name.startsWith("_") && !own.has(id.name) && !isKnown(id.name)) note(id, "missing-transaction-prefix");
  }
  for (const name of ATTRIBUTE_LISTS.flatMap((list) => ctx.meta?.[list] ?? [])) {
    if (!isKnown(name)) note(firstUse(ctx, name), "misplaced-attribute");
  }
}

function noteReturnStrings(ctx: ScriptContext, note: Note): void {
  if (ctx.kind !== "commerce") return;
  const uncertain = uncertainReturnStrings(ctx.program);
  for (const statement of uncertain) note(statement, "return-string-scope", "return-string-overwritten", "wrong-attribute");
  for (const write of returnStringWrites(ctx.program)) {
    if (!declaredIn(ctx, write.name, "header") && !declaredIn(ctx, write.name, "line")) note(write, "return-string-scope");
    // One that is not certain can set the same attribute again.
    if (uncertain.length > 0) note(write, "return-string-overwritten");
  }
}

/** `<line> <rule>` for every line where the rule could not judge; lines are zero-based. */
export function linesNotJudged(ctx: ScriptContext, lineStarts: readonly number[]): ReadonlySet<string> {
  const found = new Set<string>();
  const note: Note = ({ start, end }, ...rules) => {
    for (let line = lineOf(lineStarts, start); line <= lineOf(lineStarts, end); line++) for (const rule of rules) found.add(`${line} ${rule}`);
  };
  for (const noteIn of [noteFunctions, noteLibraries, noteQueries, noteLoops, noteAttributes, noteReturnStrings, noteScriptTypeReturns, noteAttributeTypes]) noteIn(ctx, note);
  return found;
}
