// Pure, lightweight BMQL query parser for autocomplete, hover, and schema validation.

import { walk } from "./analysis.ts";
import type { Program } from "./ast.ts";

export interface BmqlStringCall {
  sql: string;
  contentStart: number;
  contentEnd: number;
}

/** Finds all static `bmql("...")` calls where the first argument is a string literal. */
export function findBmqlStringCalls(program: Program, source: string): BmqlStringCall[] {
  const calls: BmqlStringCall[] = [];
  walk(program, (node) => {
    if (node.kind !== "Call") return;
    if (node.callee.kind !== "Identifier" || node.callee.name.toLowerCase() !== "bmql") return;
    const first = node.args[0];
    if (first === undefined || first.kind !== "String" || first.end - first.start < 2) return;
    const contentStart = first.start + 1;
    const contentEnd = first.end - 1;
    calls.push({ sql: source.slice(contentStart, contentEnd), contentStart, contentEnd });
  });
  return calls;
}

export interface BmqlSpan {
  name: string;
  start: number;
  end: number;
}

export interface ParsedBmqlQuery {
  table: BmqlSpan | null;
  selectColumns: BmqlSpan[];
  whereColumns: BmqlSpan[];
  orderByColumns: BmqlSpan[];
}

export type BmqlCursorContext =
  | { kind: "table"; prefix: string; start: number }
  | { kind: "column"; tableName: string | null; prefix: string; start: number }
  | { kind: "none" };

interface BmqlToken {
  kind: "word" | "bind" | "string" | "number" | "punct";
  text: string;
  start: number;
  end: number;
}

const SQL_KEYWORDS = new Set([
  "select", "distinct", "from", "where", "and", "or", "not", "in", "is", "null",
  "like", "between", "order", "by", "asc", "desc", "group", "having", "limit",
  "offset", "as", "true", "false", "case", "when", "then", "else", "end",
  "count", "sum", "min", "max", "avg", "upper", "lower", "trim",
]);

function tokenizeBmql(sql: string): BmqlToken[] {
  const tokens: BmqlToken[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "'") {
      const start = i++;
      while (i < sql.length && sql[i] !== "'") i += sql[i] === "\\" ? 2 : 1;
      if (i < sql.length) i++;
      tokens.push({ kind: "string", text: sql.slice(start, i), start, end: i });
    } else if (ch === "$") {
      const start = i++;
      while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i++;
      tokens.push({ kind: "bind", text: sql.slice(start, i), start, end: i });
    } else if (/[A-Za-z_]/.test(ch)) {
      const start = i++;
      while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i++;
      tokens.push({ kind: "word", text: sql.slice(start, i), start, end: i });
    } else if (/[0-9]/.test(ch)) {
      const start = i++;
      while (i < sql.length && /[0-9.]/.test(sql[i])) i++;
      tokens.push({ kind: "number", text: sql.slice(start, i), start, end: i });
    } else {
      tokens.push({ kind: "punct", text: ch, start: i, end: i + 1 });
      i++;
    }
  }
  return tokens;
}

function isKeyword(tok: BmqlToken | undefined, kw: string): boolean {
  return tok !== undefined && tok.kind === "word" && tok.text.toLowerCase() === kw;
}

function parseSelectList(tokens: readonly BmqlToken[], startIdx: number, endIdx: number): BmqlSpan[] {
  const cols: BmqlSpan[] = [];
  let expectCol = true;
  for (let i = startIdx; i < endIdx; i++) {
    const tok = tokens[i];
    if (tok.kind === "punct" && tok.text === ",") { expectCol = true; continue; }
    if (isKeyword(tok, "distinct")) continue;
    if (expectCol && tok.kind === "word" && !SQL_KEYWORDS.has(tok.text.toLowerCase())) {
      if (tokens[i + 1]?.kind === "punct" && tokens[i + 1].text === "(") continue;
      cols.push({ name: tok.text, start: tok.start, end: tok.end });
      expectCol = false;
    }
  }
  return cols;
}

function parseClauseColumns(tokens: readonly BmqlToken[], startIdx: number, endIdx: number): BmqlSpan[] {
  const cols: BmqlSpan[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    const tok = tokens[i];
    if (tok.kind !== "word" || SQL_KEYWORDS.has(tok.text.toLowerCase())) continue;
    if (tokens[i + 1]?.kind === "punct" && tokens[i + 1].text === "(") continue;
    cols.push({ name: tok.text, start: tok.start, end: tok.end });
  }
  return cols;
}

/** Parses a static BMQL SELECT query into table and column references with character spans. */
export function parseBmqlQuery(sql: string): ParsedBmqlQuery | null {
  const tokens = tokenizeBmql(sql);
  if (tokens.length === 0 || !isKeyword(tokens[0], "select")) return null;

  const fromIdx = tokens.findIndex((t) => isKeyword(t, "from"));
  const whereIdx = tokens.findIndex((t) => isKeyword(t, "where"));
  const orderIdx = tokens.findIndex((t) => isKeyword(t, "order"));
  const groupIdx = tokens.findIndex((t) => isKeyword(t, "group"));
  const limitIdx = tokens.findIndex((t) => isKeyword(t, "limit"));

  const selectEnd = fromIdx !== -1 ? fromIdx : tokens.length;
  const selectColumns = parseSelectList(tokens, 1, selectEnd);

  const tableTok = fromIdx !== -1 ? tokens[fromIdx + 1] : undefined;
  const table = tableTok !== undefined && tableTok.kind === "word" && !SQL_KEYWORDS.has(tableTok.text.toLowerCase())
    ? { name: tableTok.text, start: tableTok.start, end: tableTok.end }
    : null;

  const whereEnd = [orderIdx, groupIdx, limitIdx, tokens.length].filter((n) => n > whereIdx && n !== -1).sort((a, b) => a - b)[0] ?? tokens.length;
  const whereColumns = whereIdx !== -1 ? parseClauseColumns(tokens, whereIdx + 1, whereEnd) : [];

  const orderEnd = [limitIdx, tokens.length].filter((n) => n > orderIdx && n !== -1).sort((a, b) => a - b)[0] ?? tokens.length;
  const orderByColumns = orderIdx !== -1 ? parseClauseColumns(tokens, orderIdx + 1, orderEnd) : [];

  return { table, selectColumns, whereColumns, orderByColumns };
}

function isInsideSingleQuote(sql: string, offset: number): boolean {
  let inQuote = false;
  for (let i = 0; i < offset && i < sql.length; i++) {
    if (sql[i] === "\\" && inQuote) { i++; continue; }
    if (sql[i] === "'") inQuote = !inQuote;
  }
  return inQuote;
}

/** Determines whether the cursor inside a BMQL string is completing a table name or a column name. */
export function bmqlCursorContext(sql: string, offset: number): BmqlCursorContext {
  if (isInsideSingleQuote(sql, offset)) return { kind: "none" };
  const before = sql.slice(0, offset);
  if (/\$[A-Za-z0-9_]*$/.test(before)) return { kind: "none" };

  const prefixMatch = /([A-Za-z0-9_]*)$/.exec(before);
  const prefix = prefixMatch ? prefixMatch[1] : "";
  const start = offset - prefix.length;
  const beforePrefix = before.slice(0, start);

  if (/\bFROM\s+$/i.test(beforePrefix)) {
    return { kind: "table", prefix, start };
  }

  const parsed = parseBmqlQuery(sql);
  const tableName = parsed?.table?.name ?? null;
  if (/\b(SELECT|WHERE|AND|OR|ORDER\s+BY|GROUP\s+BY)\s+$/i.test(beforePrefix) || /,\s*$/.test(beforePrefix)) {
    return { kind: "column", tableName, prefix, start };
  }
  return { kind: "none" };
}
