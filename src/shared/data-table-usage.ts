// Pure BMQL data-table usage analysis: static + dynamic queries, all verbs, JOINs, and missing indexes.

import { walk } from "./analysis.ts";
import type { Expression, Program, Statement } from "./ast.ts";
import type { ParsedDataTable } from "./data-tables.ts";
import { lacksIndex } from "./index-rules.ts";
import { parse } from "./parser.ts";
import { classifyScriptFile, normalizePath } from "./pathing.ts";

export type BmqlVerb = "SELECT" | "INSERT" | "UPDATE" | "MODIFY" | "DELETE";

export interface BmqlTableRef {
  name: string;
  alias: string | null;
}

export interface BmqlWhereRef {
  alias: string | null;
  column: string;
}

export interface AnalyzedBmqlSql {
  verb: BmqlVerb;
  tables: BmqlTableRef[];
  whereColumns: BmqlWhereRef[];
}

export interface ExtractedBmqlQuery {
  line: number;
  sql: string;
  dynamic: boolean;
}

export interface DataTableQueryMatch {
  line: number;
  sql: string;
  dynamic: boolean;
  verb: BmqlVerb;
  whereColumns: string[];
}

export interface DataTableScriptUsage {
  relativePath: string;
  label: string;
  queries: DataTableQueryMatch[];
}

export interface DataTableUsageEntry {
  scripts: DataTableScriptUsage[];
}

export interface DataTableUsageFile {
  version: 1;
  analyzedAt: string;
  tables: Record<string, DataTableUsageEntry>;
}

export interface MissingIndexFinding {
  column: string;
  scripts: string[];
}

export interface EnvironmentScriptSource {
  relativePath: string;
  source: string;
}

interface SqlToken {
  kind: "word" | "bind" | "string" | "number" | "punct" | "placeholder";
  text: string;
}

const DYNAMIC_PLACEHOLDER = "<dynamic>";

const SQL_KEYWORDS = new Set([
  "select", "distinct", "from", "where", "and", "or", "not", "in", "is", "null",
  "like", "between", "order", "by", "asc", "desc", "group", "having", "limit",
  "offset", "as", "true", "false", "case", "when", "then", "else", "end",
  "insert", "into", "values", "update", "modify", "set", "delete",
  "join", "inner", "left", "right", "outer", "full", "cross", "on",
  "count", "sum", "min", "max", "avg", "upper", "lower", "trim",
]);

const VERBS = new Set<string>(["select", "insert", "update", "modify", "delete"]);

function isKw(tok: SqlToken | undefined, kw: string): boolean {
  return tok !== undefined && tok.kind === "word" && tok.text.toLowerCase() === kw;
}

function isIdent(tok: SqlToken | undefined): tok is SqlToken {
  return tok !== undefined && tok.kind === "word" && !SQL_KEYWORDS.has(tok.text.toLowerCase());
}

function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith(DYNAMIC_PLACEHOLDER, i)) {
      tokens.push({ kind: "placeholder", text: DYNAMIC_PLACEHOLDER });
      i += DYNAMIC_PLACEHOLDER.length;
      continue;
    }
    const ch = sql[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "'") {
      const start = i++;
      while (i < sql.length && sql[i] !== "'") i += sql[i] === "\\" ? 2 : 1;
      if (i < sql.length) i++;
      tokens.push({ kind: "string", text: sql.slice(start, i) });
    } else if (ch === "$") {
      const start = i++;
      while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i++;
      tokens.push({ kind: "bind", text: sql.slice(start, i) });
    } else if (/[A-Za-z_]/.test(ch)) {
      const start = i++;
      while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i++;
      tokens.push({ kind: "word", text: sql.slice(start, i) });
    } else if (/[0-9]/.test(ch)) {
      const start = i++;
      while (i < sql.length && /[0-9.]/.test(sql[i])) i++;
      tokens.push({ kind: "number", text: sql.slice(start, i) });
    } else {
      tokens.push({ kind: "punct", text: ch });
      i++;
    }
  }
  return tokens;
}

function readTableAndAlias(tokens: readonly SqlToken[], idx: number): BmqlTableRef | null {
  const nameTok = tokens[idx];
  if (!isIdent(nameTok)) return null;
  const next = tokens[idx + 1];
  if (isKw(next, "as") && isIdent(tokens[idx + 2])) {
    return { name: nameTok.text, alias: tokens[idx + 2].text };
  }
  if (isIdent(next)) {
    return { name: nameTok.text, alias: next.text };
  }
  return { name: nameTok.text, alias: null };
}

function extractTables(tokens: readonly SqlToken[], verb: BmqlVerb): BmqlTableRef[] {
  const tables: BmqlTableRef[] = [];
  if (verb === "INSERT") {
    const idx = isKw(tokens[1], "into") ? 2 : 1;
    const ref = readTableAndAlias(tokens, idx);
    if (ref !== null) tables.push(ref);
    return tables;
  }
  if (verb === "UPDATE" || verb === "MODIFY") {
    const ref = readTableAndAlias(tokens, 1);
    if (ref !== null) tables.push(ref);
    return tables;
  }
  if (verb === "DELETE") {
    const idx = isKw(tokens[1], "from") ? 2 : 1;
    const ref = readTableAndAlias(tokens, idx);
    if (ref !== null) tables.push(ref);
    return tables;
  }
  const fromIdx = tokens.findIndex((t) => isKw(t, "from"));
  if (fromIdx === -1) return tables;
  const primary = readTableAndAlias(tokens, fromIdx + 1);
  if (primary !== null) tables.push(primary);
  for (let i = fromIdx + 1; i < tokens.length; i++) {
    if (isKw(tokens[i], "where") || isKw(tokens[i], "order") || isKw(tokens[i], "group")) break;
    if (isKw(tokens[i], "join")) {
      const joined = readTableAndAlias(tokens, i + 1);
      if (joined !== null) tables.push(joined);
    }
  }
  return tables;
}

function extractWhereColumns(tokens: readonly SqlToken[]): BmqlWhereRef[] {
  const whereIdx = tokens.findIndex((t) => isKw(t, "where"));
  if (whereIdx === -1) return [];
  const refs: BmqlWhereRef[] = [];
  for (let i = whereIdx + 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (isKw(tok, "order") || isKw(tok, "group") || isKw(tok, "limit")) break;
    if (!isIdent(tok)) continue;
    if (tokens[i + 1]?.kind === "punct" && tokens[i + 1].text === "(") continue;
    if (tokens[i + 1]?.kind === "punct" && tokens[i + 1].text === "." && isIdent(tokens[i + 2])) {
      refs.push({ alias: tok.text, column: tokens[i + 2].text });
      i += 2;
      continue;
    }
    refs.push({ alias: null, column: tok.text });
  }
  return refs;
}

/** Parses a static or reconstructed BMQL statement into verb, tables (including JOINs), and WHERE columns. */
export function analyzeBmqlSql(sql: string): AnalyzedBmqlSql | null {
  const tokens = tokenizeSql(sql);
  if (tokens.length === 0 || tokens[0].kind !== "word") return null;
  const head = tokens[0].text.toLowerCase();
  if (!VERBS.has(head)) return null;
  const verb = head.toUpperCase() as BmqlVerb;
  const tables = extractTables(tokens, verb);
  if (tables.length === 0) return null;
  const whereColumns = verb === "INSERT" ? [] : extractWhereColumns(tokens);
  return { verb, tables, whereColumns };
}

interface ResolvedValue {
  text: string;
  dynamic: boolean;
}

interface TraceState {
  strings: Map<string, ResolvedValue>;
  builders: Map<string, ResolvedValue>;
  dicts: Map<string, Map<string, string>>;
}

function evalExpr(expr: Expression, state: TraceState): ResolvedValue | null {
  if (expr.kind === "String") return { text: expr.value, dynamic: false };
  if (expr.kind === "Identifier") return state.strings.get(expr.name) ?? null;
  if (expr.kind === "Binary" && expr.operator === "+") {
    const left = evalExpr(expr.left, state) ?? { text: DYNAMIC_PLACEHOLDER, dynamic: true };
    const right = evalExpr(expr.right, state) ?? { text: DYNAMIC_PLACEHOLDER, dynamic: true };
    return { text: left.text + right.text, dynamic: true };
  }
  if (expr.kind === "Call" && expr.callee.kind === "Identifier") {
    const name = expr.callee.name.toLowerCase();
    if (name === "sbtostring" && expr.args[0]?.kind === "Identifier") {
      const built = state.builders.get(expr.args[0].name);
      return built === undefined ? null : { text: built.text, dynamic: true };
    }
  }
  return null;
}

function applyFieldMap(sql: string, fieldMapExpr: Expression | undefined, state: TraceState): ResolvedValue {
  if (fieldMapExpr === undefined || fieldMapExpr.kind !== "Identifier") return { text: sql, dynamic: false };
  const map = state.dicts.get(fieldMapExpr.name);
  if (map === undefined || map.size === 0) return { text: sql, dynamic: false };
  let replaced = false;
  const next = sql.replace(/\$([A-Za-z0-9_]+)/g, (match, key: string) => {
    const val = map.get(key);
    if (val === undefined) return match;
    replaced = true;
    return val;
  });
  return { text: next, dynamic: replaced };
}

function lineOfOffset(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function updateStateFromStatement(stmt: Statement, state: TraceState): void {
  if (stmt.kind === "Assign" && stmt.target.kind === "Identifier") {
    if (stmt.value.kind === "Call" && stmt.value.callee.kind === "Identifier" && stmt.value.callee.name.toLowerCase() === "stringbuilder") {
      const init = stmt.value.args[0] ? evalExpr(stmt.value.args[0], state) : { text: "", dynamic: false };
      state.builders.set(stmt.target.name, init ?? { text: DYNAMIC_PLACEHOLDER, dynamic: true });
      return;
    }
    const val = evalExpr(stmt.value, state);
    if (val !== null) state.strings.set(stmt.target.name, val);
    else state.strings.delete(stmt.target.name);
    return;
  }
  if (stmt.kind === "ExpressionStatement" && stmt.expression.kind === "Call" && stmt.expression.callee.kind === "Identifier") {
    const fn = stmt.expression.callee.name.toLowerCase();
    const args = stmt.expression.args;
    if (fn === "sbappend" && args[0]?.kind === "Identifier") {
      const cur = state.builders.get(args[0].name) ?? { text: "", dynamic: true };
      let text = cur.text;
      for (let i = 1; i < args.length; i++) {
        const part = evalExpr(args[i], state) ?? { text: DYNAMIC_PLACEHOLDER, dynamic: true };
        text += part.text;
      }
      state.builders.set(args[0].name, { text, dynamic: true });
    } else if (fn === "put" && args[0]?.kind === "Identifier" && args[1]?.kind === "String" && args[2] !== undefined) {
      const val = evalExpr(args[2], state);
      if (val !== null) {
        const map = state.dicts.get(args[0].name) ?? new Map<string, string>();
        map.set(args[1].value, val.text);
        state.dicts.set(args[0].name, map);
      }
    }
  }
}

function collectBmqlInExpr(expr: Expression, source: string, state: TraceState, out: ExtractedBmqlQuery[]): void {
  walk(expr, (node) => {
    if (node.kind !== "Call" || node.callee.kind !== "Identifier" || node.callee.name.toLowerCase() !== "bmql") return;
    const first = node.args[0];
    if (first === undefined) return;
    const resolved = evalExpr(first, state);
    if (resolved === null) return;
    const withMap = applyFieldMap(resolved.text, node.args[2], state);
    const isStaticLiteral = first.kind === "String" && !resolved.dynamic && !withMap.dynamic;
    out.push({ line: lineOfOffset(source, node.start), sql: withMap.text, dynamic: !isStaticLiteral });
  });
}

function collectBmqlInStatements(statements: readonly Statement[], source: string, state: TraceState, out: ExtractedBmqlQuery[]): void {
  for (const stmt of statements) {
    if (stmt.kind === "Block") {
      collectBmqlInStatements(stmt.body, source, state, out);
      continue;
    }
    if (stmt.kind === "If") {
      for (const b of stmt.branches) {
        collectBmqlInExpr(b.condition, source, state, out);
        collectBmqlInStatements(b.body.body, source, state, out);
      }
      if (stmt.alternate !== null) collectBmqlInStatements(stmt.alternate.body, source, state, out);
      continue;
    }
    if (stmt.kind === "For") {
      collectBmqlInExpr(stmt.iterable, source, state, out);
      collectBmqlInStatements(stmt.body.body, source, state, out);
      continue;
    }
    if (stmt.kind === "While") {
      collectBmqlInExpr(stmt.condition, source, state, out);
      collectBmqlInStatements(stmt.body.body, source, state, out);
      continue;
    }
    updateStateFromStatement(stmt, state);
    walk(stmt, (node) => {
      if (node.kind !== "Call" || node.callee.kind !== "Identifier" || node.callee.name.toLowerCase() !== "bmql") return;
      const first = node.args[0];
      if (first === undefined) return;
      const resolved = evalExpr(first, state);
      if (resolved === null) return;
      const withMap = applyFieldMap(resolved.text, node.args[2], state);
      const isStaticLiteral = first.kind === "String" && !resolved.dynamic && !withMap.dynamic;
      out.push({ line: lineOfOffset(source, node.start), sql: withMap.text, dynamic: !isStaticLiteral });
    });
  }
}

/** Extracts static and intra-script dynamic `bmql(...)` calls from a parsed BML program. */
export function extractBmqlQueries(program: Program, source: string): ExtractedBmqlQuery[] {
  const state: TraceState = { strings: new Map(), builders: new Map(), dicts: new Map() };
  const out: ExtractedBmqlQuery[] = [];
  collectBmqlInStatements(program.body, source, state, out);
  return out;
}

export function scriptDisplayLabel(relativePath: string): string {
  const normalized = normalizePath(relativePath);
  const classified = classifyScriptFile(normalized);
  if (classified === null) return normalized;
  const { kind, varName, process } = classified.location;
  if (kind === "util") return `util.${varName}`;
  return process !== null ? `commerce.${varName} (${process})` : `commerce.${varName}`;
}

function resolveWhereForTable(
  parsed: AnalyzedBmqlSql,
  tableRef: BmqlTableRef,
  tableByLower: ReadonlyMap<string, ParsedDataTable>,
): string[] {
  const cols = new Set<string>();
  const targetLower = tableRef.name.toLowerCase();
  const aliasLower = tableRef.alias?.toLowerCase() ?? null;
  const singleTable = parsed.tables.length === 1;
  const schema = tableByLower.get(targetLower);
  for (const w of parsed.whereColumns) {
    if (w.alias !== null) {
      const refAlias = w.alias.toLowerCase();
      if (refAlias === aliasLower || refAlias === targetLower) cols.add(w.column);
    } else if (singleTable) {
      cols.add(w.column);
    } else if (schema !== undefined && schema.columns.some((c) => c.name.toLowerCase() === w.column.toLowerCase())) {
      cols.add(w.column);
    }
  }
  return [...cols];
}

/** Analyzes all `.bml` scripts in one Environment and builds the `data-table-usage.json` model. */
export function analyzeDataTableUsage(
  scripts: readonly EnvironmentScriptSource[],
  tables: readonly ParsedDataTable[],
  analyzedAt = new Date().toISOString(),
): DataTableUsageFile {
  const tableByLower = new Map<string, ParsedDataTable>();
  for (const t of tables) tableByLower.set(t.name.toLowerCase(), t);

  const byTable = new Map<string, Map<string, DataTableScriptUsage>>();

  for (const script of scripts) {
    const normalizedPath = normalizePath(script.relativePath);
    const label = scriptDisplayLabel(normalizedPath);
    const queries = extractBmqlQueries(parse(script.source).program, script.source);
    for (const q of queries) {
      const analyzed = analyzeBmqlSql(q.sql);
      if (analyzed === null) continue;
      for (const tableRef of analyzed.tables) {
        const canonical = tableByLower.get(tableRef.name.toLowerCase())?.name ?? tableRef.name;
        const scriptMap = byTable.get(canonical) ?? new Map<string, DataTableScriptUsage>();
        const entry = scriptMap.get(normalizedPath) ?? { relativePath: normalizedPath, label, queries: [] };
        entry.queries.push({
          line: q.line,
          sql: q.sql,
          dynamic: q.dynamic,
          verb: analyzed.verb,
          whereColumns: resolveWhereForTable(analyzed, tableRef, tableByLower),
        });
        scriptMap.set(normalizedPath, entry);
        byTable.set(canonical, scriptMap);
      }
    }
  }

  const result: Record<string, DataTableUsageEntry> = {};
  for (const [tableName, scriptMap] of [...byTable.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sortedScripts = [...scriptMap.values()].sort((a, b) => a.label.localeCompare(b.label));
    result[tableName] = { scripts: sortedScripts };
  }
  return { version: 1, analyzedAt, tables: result };
}

/** Looks up a table's usage entry case-insensitively. */
export function lookupDataTableUsage(file: DataTableUsageFile | null, tableName: string): DataTableUsageEntry | null {
  if (file === null) return null;
  const target = tableName.toLowerCase();
  for (const [key, entry] of Object.entries(file.tables)) {
    if (key.toLowerCase() === target) return entry;
  }
  return null;
}

/** Returns WHERE columns used on `table` that have no Index. */
export function computeMissingIndexes(table: ParsedDataTable, usage: DataTableUsageEntry | null): MissingIndexFinding[] {
  if (usage === null) return [];
  const colByLower = new Map(table.columns.map((c) => [c.name.toLowerCase(), c]));
  const scriptsByCol = new Map<string, Set<string>>();

  for (const script of usage.scripts) {
    for (const q of script.queries) {
      for (const colName of q.whereColumns) {
        const schemaCol = colByLower.get(colName.toLowerCase());
        if (schemaCol === undefined || !lacksIndex(schemaCol)) continue;
        const set = scriptsByCol.get(schemaCol.name) ?? new Set<string>();
        set.add(script.label);
        scriptsByCol.set(schemaCol.name, set);
      }
    }
  }

  return [...scriptsByCol.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([column, set]) => ({ column, scripts: [...set].sort() }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses `metadata/data-table-usage.json`; returns null if malformed. */
export function parseDataTableUsageJson(text: string): DataTableUsageFile | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed.version !== 1 || typeof parsed.analyzedAt !== "string" || !isRecord(parsed.tables)) {
      return null;
    }
    return parsed as unknown as DataTableUsageFile;
  } catch {
    return null;
  }
}
