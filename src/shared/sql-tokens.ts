// Tokens of a BMQL statement, for the modules that read one.

export interface SqlToken {
  kind: "word" | "bind" | "string" | "number" | "punct" | "placeholder";
  text: string;
}

/** Stands for text that a script adds to a query while it runs. */
export const DYNAMIC_PLACEHOLDER = "<dynamic>";

export function isKw(tok: SqlToken | undefined, kw: string): boolean {
  return tok !== undefined && tok.kind === "word" && tok.text.toLowerCase() === kw;
}

export function tokenizeSql(sql: string): SqlToken[] {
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
