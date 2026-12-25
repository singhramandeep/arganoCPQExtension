// Finds a WHERE clause that a query builds while it runs, so that its columns cannot be read from the script.

import { DYNAMIC_PLACEHOLDER, isKw, tokenizeSql } from "./sql-tokens.ts";
import type { SqlToken } from "./sql-tokens.ts";

const VALUE_WORDS = ["like", "in", "between"];
const CLAUSE_ENDS = ["order", "group", "limit"];

/** Whether the token at `i` is a value (`col = $v`, `IN ($a, $b)`), so it cannot hold a condition. */
function isValue(tokens: readonly SqlToken[], i: number): boolean {
  const before = tokens[i - 1];
  if (before === undefined) return false;
  if (before.kind === "punct" && ["=", "<", ">", ","].includes(before.text)) return true;
  if (before.kind === "punct" && before.text === "(") return tokens[i - 2]?.kind === "word" && !["and", "or", "not", "where"].some((kw) => isKw(tokens[i - 2], kw));
  if (isKw(before, "and")) {
    // `BETWEEN $a AND $b`
    return isKw(tokens[i - 3], "between");
  }
  return VALUE_WORDS.some((kw) => isKw(before, kw));
}

/** True for `WHERE $where` and for text added to a query; false when only values, columns or a table name are filled in. */
export function hasRuntimeWhere(sql: string): boolean {
  const tokens = tokenizeSql(sql);
  if (isKw(tokens[0], "insert")) return false;
  const changesRows = isKw(tokens[0], "update") || isKw(tokens[0], "modify");
  const whereAt = tokens.findIndex((t) => isKw(t, "where"));
  const tableAt = changesRows ? 1 : tokens.findIndex((t) => isKw(t, "from")) + 1;
  if (tableAt === 0) return false;
  for (let i = tableAt + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (CLAUSE_ENDS.some((kw) => isKw(token, kw))) return false;
    if (token.text !== DYNAMIC_PLACEHOLDER && token.kind !== "bind") continue;
    if (isValue(tokens, i)) continue;
    const inSet = changesRows && (whereAt === -1 || i < whereAt);
    if (inSet && isKw(tokens[i - 1], "set")) continue;
    // `$useFilter AND col = $v` switches one condition on or off; its columns are in the text.
    if (token.kind === "bind" && i > whereAt && whereAt !== -1 && isKw(tokens[i + 1], "and")) continue;
    return true;
  }
  return false;
}
