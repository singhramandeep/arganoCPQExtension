import { findBmqlStringCalls, parseBmqlQuery } from "../bmql.ts";
import type { ParsedBmqlQuery } from "../bmql.ts";
import { assignedNames, walk } from "../analysis.ts";
import { formFor } from "../catalog.ts";
import type { CatalogFunction } from "../catalog.ts";
import type { ParsedDataTable, ParsedDataTableColumn } from "../data-tables.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { lacksIndex } from "../index-rules.ts";
import { KEYWORD_DESCRIPTIONS } from "../keywords.ts";
import { attributeListOf, returnStringWriteAt } from "../return-strings.ts";
import { attributeListRule } from "../rules/attribute-lists.ts";
import { undefinedVariableRule } from "../rules/variables.ts";
import { symbolAt } from "../symbols.ts";
import type { ScriptContext } from "../script-context.ts";
import { attributeUsers, dataTableUsers } from "../usages.ts";
import type { CommerceAttributeEntry } from "../workspace-index.ts";
import { attributeMarkdown } from "./attribute-docs.ts";
import { configAttributeMarkdown } from "./config-attribute-docs.ts";
import { dataTableColumnMarkdown, dataTableMarkdown, unknownColumnMarkdown } from "./data-table-docs.ts";
import { examplesMarkdown, functionMarkdown, libraryMarkdown, openDocLink } from "./docs.ts";
import { codeBlock, escapeMarkdown } from "./markdown.ts";
import { lineNameNotFoundMarkdown, LOOSE_SCRIPT_ADVICE, notFoundMarkdown } from "./not-found-docs.ts";
import { localVariableMarkdown, parameterMarkdown } from "./variable-docs.ts";

export interface Hover {
  markdown: string;
  start: number;
  end: number;
}

function attributeHoverMarkdown(ctx: ScriptContext, entry: CommerceAttributeEntry): string {
  const name = entry.attribute.variableName;
  const declaredList = ctx.meta?.[entry.scope];
  const declaredInMeta = ctx.meta !== null ? (declaredList?.includes(name) ?? false) : undefined;
  return attributeMarkdown(entry, declaredInMeta, {
    users: attributeUsers(ctx.index, ctx.path, name),
    alsoInOtherScope: ctx.index.commerceAttributes(ctx.path).some((e) => e.attribute.variableName === name && e.scope !== entry.scope),
    scriptPath: ctx.path,
    process: ctx.index.processTitle(ctx.path, entry.processVarName),
    match: ctx.index.matchingAttribute(ctx.path, entry),
    attributesFile: ctx.index.attributesFilePath(ctx.path, entry.processVarName),
  });
}

/** Oracle's constants are plain names in a script, such as BM_REASON_STATUS_PENDING. */
const CONSTANT_NAME = /^(\$?BM_\w+\$?|j?NaN)$/i;

/** The catalog entry of a statement keyword. */
const KEYWORD_ENTRIES: ReadonlyMap<string, string> = new Map([
  ["if", "if..."],
  ["elif", "if...else...if"],
  ["else", "if...else"],
  ["for", "for...loop"],
  ["break", "break"],
  ["continue", "continue"],
  ["print", "print"],
]);

function builtinMarkdown(fn: CatalogFunction): string {
  return `${functionMarkdown(fn)}\n\n${openDocLink(fn)}`;
}

/** The attribute a bare name stands for. A Util library cannot read quote attributes, so there only a `_` name can be one. */
function bareAttribute(ctx: ScriptContext, name: string): CommerceAttributeEntry | undefined {
  return ctx.kind === "util" && !name.startsWith("_") ? undefined : ctx.index.lookupCommerceAttribute(ctx.path, name);
}

/** The text of the editor's own warning, so that a hover cannot say something else about the name. */
function warningNote({ message }: Diagnostic): string {
  return `**Warning**: ${escapeMarkdown(message)}`;
}

/** A header attribute that is read by its attributes.json name: the warning, and the attribute that BML has under another name. */
function missingPrefixMarkdown(ctx: ScriptContext, name: string): string | null {
  const warning = attributeListRule(ctx).find((d) => d.code === "missing-transaction-prefix" && d.data?.name === name);
  const attribute = warning?.data === undefined ? undefined : ctx.index.lookupCommerceAttribute(ctx.path, warning.data.bmlName, "mainDocAttributes");
  return warning === undefined || attribute === undefined ? null : `${warningNote(warning)}\n\n${attributeHoverMarkdown(ctx, attribute)}`;
}

/** A line-only name that is read at header level: the editor's error, and the line attribute when it is saved. */
function lineOnlyMarkdown(ctx: ScriptContext, name: string, offset: number): string | null {
  const error = undefinedVariableRule(ctx).find((d) => d.data?.lineOnly === "true" && d.start <= offset && offset <= d.end);
  if (error === undefined) return null;
  const attribute = ctx.index.lookupCommerceAttribute(ctx.path, name, "subDocAttributes");
  return `${warningNote(error)}\n\n${attribute === undefined ? codeBlock("bml", `(line attribute) ${name}`) : attributeHoverMarkdown(ctx, attribute)}`;
}

/** A local variable, with the warning when its name looks like an attribute that is not known. */
function localMarkdown(ctx: ScriptContext, name: string, offset: number): string {
  const markdown = localVariableMarkdown(ctx, name, offset);
  const warning = undefinedVariableRule(ctx).find((d) => d.code === "undefined-attribute" && d.data?.name === name);
  return warning === undefined ? markdown : `${markdown}\n\n${warningNote(warning)}`;
}

function variableMarkdown(ctx: ScriptContext, name: string, offset: number): string {
  const isAssigned = assignedNames(ctx.program).has(name);
  const parameter = ctx.parameters?.find((p) => p.name === name);
  if (parameter !== undefined) return parameterMarkdown(ctx, parameter);
  const mistake = name.startsWith("_") ? (lineOnlyMarkdown(ctx, name, offset) ?? missingPrefixMarkdown(ctx, name)) : null;
  if (mistake !== null) return mistake;
  const config = ctx.index.configAttributes(ctx.path)?.attributes.find((e) => e.attribute.variableName === name);
  if (config !== undefined) return configAttributeMarkdown(config);
  const attribute = bareAttribute(ctx, name);
  if (attribute !== undefined) {
    const markdown = attributeHoverMarkdown(ctx, attribute);
    return ctx.kind === null && !isAssigned && !name.startsWith("_") ? `${markdown}\n\n${LOOSE_SCRIPT_ADVICE}` : markdown;
  }
  const constant = CONSTANT_NAME.test(name) ? ctx.catalog.lookup(name.replace(/\$/g, "")) : undefined;
  if (constant !== undefined) return builtinMarkdown(constant);
  if (name.startsWith("_")) return `${codeBlock("bml", `(attribute) ${name}`)}\n\nSystem or quote attribute provided by CPQ.`;
  if (isAssigned) return localMarkdown(ctx, name, offset);
  if (name.toLowerCase() === "transactionline") return `${codeBlock("bml", `(transaction lines) ${name}`)}\n\nThe lines of the transaction, for a \`for\` loop. Provided by CPQ.`;
  return notFoundMarkdown(ctx, name);
}

/** `line.<name>`. Nothing is said about a header attribute there: it exists, but not on the line. */
function memberMarkdown(ctx: ScriptContext, name: string): string | null {
  const isSystemStyle = name.startsWith("_");
  if (ctx.kind === "util" && !isSystemStyle) return lineNameNotFoundMarkdown(ctx, name);
  const lineAttr = ctx.index.lookupCommerceAttribute(ctx.path, name, "subDocAttributes");
  const attribute = lineAttr ?? ctx.index.lookupCommerceAttribute(ctx.path, name, "systemAttributes");
  if (attribute !== undefined) return attributeHoverMarkdown(ctx, attribute);
  if (isSystemStyle) return ctx.index.commerceAttributes(ctx.path).length > 0 ? null : `${codeBlock("bml", `(line attribute) ${name}`)}\n\nSystem or quote line attribute provided by CPQ.`;
  return ctx.index.lookupCommerceAttribute(ctx.path, name) === undefined ? lineNameNotFoundMarkdown(ctx, name) : null;
}

function unindexedWhereColumns(ctx: ScriptContext, table: ParsedDataTable, query: ParsedBmqlQuery): string[] {
  return query.whereColumns
    .map((ref) => ctx.index.lookupDataTableColumn(ctx.path, table.name, ref.name))
    .filter((col): col is ParsedDataTableColumn => col !== undefined && lacksIndex(col))
    .map((col) => col.name);
}

function tableHoverMarkdown(ctx: ScriptContext, table: ParsedDataTable, query: ParsedBmqlQuery, now: number): string {
  const fetchedAt = ctx.index.dataTablesFile(ctx.path)?.fetchedAt ?? "";
  // A loose file can borrow the tables of an environment that it is not in.
  const tablesPath = ctx.index.dataTablesSource(ctx.path)?.path ?? ctx.path;
  const scriptPath = tablesPath.startsWith(`${ctx.index.rootOf(ctx.path)}/metadata/`) ? ctx.path : tablesPath;
  return dataTableMarkdown(table, {
    fetched: { at: fetchedAt, environment: { scriptPath } },
    now,
    users: dataTableUsers(ctx.index, ctx.path, table.name),
    unindexedWhere: unindexedWhereColumns(ctx, table, query),
  });
}

function bmqlHoverAt(ctx: ScriptContext, offset: number, now: number): Hover | null {
  const call = findBmqlStringCalls(ctx.program, ctx.source).find((c) => offset >= c.contentStart && offset <= c.contentEnd);
  if (call === undefined) return null;
  const parsed = parseBmqlQuery(call.sql);
  if (parsed === null || parsed.table === null) return null;
  const rel = offset - call.contentStart;
  const table = ctx.index.lookupDataTable(ctx.path, parsed.table.name);
  if (table === undefined) return null;
  const span = (s: { start: number; end: number }) => ({ start: call.contentStart + s.start, end: call.contentStart + s.end });

  if (rel >= parsed.table.start && rel <= parsed.table.end) return { markdown: tableHoverMarkdown(ctx, table, parsed, now), ...span(parsed.table) };
  const hit = [...parsed.selectColumns, ...parsed.whereColumns, ...parsed.orderByColumns].find((c) => rel >= c.start && rel <= c.end);
  if (hit === undefined) return null;
  const col = ctx.index.lookupDataTableColumn(ctx.path, table.name, hit.name);
  const markdown = col === undefined ? unknownColumnMarkdown(table.name, hit.name) : dataTableColumnMarkdown(table.name, col);
  return { markdown, ...span(hit) };
}

function keywordHover(ctx: ScriptContext, offset: number): Hover | null {
  const token = ctx.parsed.tokens.find((t) => t.kind === "ident" && t.start <= offset && offset <= t.end && KEYWORD_DESCRIPTIONS.has(t.text.toLowerCase()));
  if (token === undefined) return null;
  const word = token.text.toLowerCase();
  const fn = ctx.catalog.lookup(KEYWORD_ENTRIES.get(word) ?? "");
  const parts = [codeBlock("bml", `(keyword) ${word}`), KEYWORD_DESCRIPTIONS.get(word) ?? ""];
  if (fn !== undefined && fn.entry.syntaxes.length > 0) parts.push(codeBlock("bml", fn.entry.syntaxes.join("\n")));
  if (fn !== undefined) parts.push(examplesMarkdown(fn), openDocLink(fn));
  const markdown = parts.join("\n\n");
  return { markdown, start: token.start, end: token.end };
}

function returnStringHover(ctx: ScriptContext, offset: number): Hover | null {
  const write = returnStringWriteAt(ctx.program, offset);
  if (write === undefined) return null;
  const entry = ctx.index.lookupReturnStringAttribute(ctx.path, write.name, attributeListOf(write.scope));
  return entry === undefined ? null : { markdown: attributeHoverMarkdown(ctx, entry), start: write.start, end: write.end };
}

function argumentCount(ctx: ScriptContext, calleeStart: number): number {
  let count = 0;
  walk(ctx.program, (node) => {
    if (node.kind === "Call" && node.callee.start === calleeStart) count = node.args.length;
  });
  return count;
}

/** BML allows a variable or parameter named `date`; then `date[0]` reads it. */
function isVariable(ctx: ScriptContext, name: string): boolean {
  let found = ctx.parameterNames?.includes(name) ?? false;
  walk(ctx.program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && node.target.name === name) found = true;
    if (node.kind === "For" && node.variable.name === name) found = true;
  });
  return found;
}

/** `string[3]` and `integer[]{1, 2}`: the type word of a new array. */
function arrayHover(ctx: ScriptContext, offset: number): Hover | null {
  const { tokens } = ctx.parsed;
  const at = tokens.findIndex((t) => t.kind === "ident" && t.start <= offset && offset <= t.end);
  const word = tokens[at];
  if (word === undefined || tokens[at + 1]?.text !== "[" || isVariable(ctx, word.text)) return null;
  let depth = 0;
  let next = at + 1;
  do {
    if (tokens[next].text === "[") depth++;
    if (tokens[next].text === "]") depth--;
    next++;
  } while (depth > 0 && next < tokens.length);
  const fn = ctx.catalog.lookup(`${word.text}[n]${tokens[next]?.text === "[" ? "[n]" : ""}`);
  return fn === undefined ? null : { markdown: builtinMarkdown(fn), start: word.start, end: word.end };
}

function symbolHover(ctx: ScriptContext, offset: number): Hover | null {
  const symbol = symbolAt(ctx.program, offset);
  if (symbol === null) return null;
  const range = { start: symbol.start, end: symbol.end };
  if (symbol.type === "builtin") {
    const fn = ctx.catalog.lookup(symbol.name);
    return fn === undefined ? null : { markdown: builtinMarkdown(formFor(fn, argumentCount(ctx, symbol.start))), ...range };
  }
  if (symbol.type === "library") {
    const target = ctx.index.resolve(ctx.path, symbol.kind, symbol.name);
    const markdown = target === undefined ? `${escapeMarkdown(symbol.kind)}.${escapeMarkdown(symbol.name)}: script not found in this environment` : libraryMarkdown(target);
    return { markdown, ...range };
  }
  if (symbol.type === "member") {
    const markdown = memberMarkdown(ctx, symbol.name);
    return markdown === null ? null : { markdown, ...range };
  }
  return { markdown: variableMarkdown(ctx, symbol.name, offset), ...range };
}

/** `now` decides whether fetched metadata counts as stale. */
export function hoverAt(ctx: ScriptContext, offset: number, now: number = Date.now()): Hover | null {
  return bmqlHoverAt(ctx, offset, now) ?? keywordHover(ctx, offset) ?? returnStringHover(ctx, offset) ?? symbolHover(ctx, offset) ?? arrayHover(ctx, offset);
}
