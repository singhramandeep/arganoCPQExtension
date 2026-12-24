// Layout-only formatter: indentation, spacing, one statement per line, brace placement and blank lines.
// It never changes tokens, comments or string contents, and leaves files with syntax errors alone.

import type { Comment, Token } from "./lexer.ts";
import { parse } from "./parser.ts";

type Role = "word" | "binary" | "unary" | "open" | "close" | "comma" | "semi" | "dot" | "blockOpen" | "blockClose" | "litOpen" | "litClose";

interface Item {
  text: string;
  start: number;
  end: number;
  /** Newlines in the source between the previous item and this one. */
  newlines: number;
  /** Set for tokens. */
  role: Role | null;
  isLineComment: boolean;
  keyword: boolean;
}

const CONTROL_KEYWORDS = new Set(["if", "elif", "else", "for", "while", "in", "return", "print", "and", "or", "not"]);
const OPERAND_PREFIX_WORDS = new Set(["return", "print", "and", "or", "not", "in"]);
const BINARY_PUNCT = new Set(["*", "/", "%", "==", "<>", "<", ">", "<=", ">=", "=", "!=", "&&", "||"]);
const OPERAND_STARTERS: readonly Role[] = ["open", "comma", "binary", "unary", "blockOpen", "blockClose", "semi", "litOpen"];

function roleOf(token: Token, prev: Item | null, stack: ("block" | "literal" | "bracket")[]): Role {
  const text = token.text;
  if (text === "{") {
    const top = stack[stack.length - 1];
    const literal = prev?.text === "]" || prev?.role === "open" || (top === "literal" && (prev?.text === "{" || prev?.text === ","));
    stack.push(literal ? "literal" : "block");
    return literal ? "litOpen" : "blockOpen";
  }
  if (text === "}") return stack.pop() === "literal" ? "litClose" : "blockClose";
  if (text === "(" || text === "[") {
    stack.push("bracket");
    return "open";
  }
  if (text === ")" || text === "]") {
    stack.pop();
    return "close";
  }
  return punctuationRole(token, prev);
}

function punctuationRole(token: Token, prev: Item | null): Role {
  const text = token.text;
  if (text === "," || text === ":") return "comma";
  if (text === ";") return "semi";
  if (text === ".") return "dot";
  if (text === "!") return "unary";
  if (text === "+" || text === "-") return startsOperand(prev) ? "unary" : "binary";
  if (BINARY_PUNCT.has(text)) return "binary";
  const lower = text.toLowerCase();
  if (token.kind === "ident" && (lower === "and" || lower === "or")) return "binary";
  return "word";
}

function startsOperand(prev: Item | null): boolean {
  if (prev === null || prev.role === null) return true;
  if (prev.role === "word") return OPERAND_PREFIX_WORDS.has(prev.text.toLowerCase());
  return OPERAND_STARTERS.includes(prev.role);
}

function buildItems(source: string, tokens: readonly Token[], comments: readonly Comment[]): Item[] {
  const merged = [
    ...tokens.filter((t) => t.kind !== "eof").map((t) => ({ start: t.start, end: t.end, text: t.text, token: t as Token | null, block: false })),
    ...comments.map((c) => ({ start: c.start, end: c.end, text: c.text, token: null as Token | null, block: c.block })),
  ].sort((a, b) => a.start - b.start);
  const items: Item[] = [];
  const stack: ("block" | "literal" | "bracket")[] = [];
  let previousEnd = 0;
  for (const m of merged) {
    const gap = source.slice(previousEnd, m.start);
    const previous = items.length === 0 ? null : items[items.length - 1];
    const role = m.token === null ? null : roleOf(m.token, previous, stack);
    items.push({
      text: m.text,
      start: m.start,
      end: m.end,
      newlines: (gap.match(/\n/g) ?? []).length,
      role,
      isLineComment: m.token === null && !m.block,
      keyword: m.token !== null && m.token.kind === "ident" && CONTROL_KEYWORDS.has(m.text.toLowerCase()),
    });
    previousEnd = m.end;
  }
  return items;
}

/** Whitespace between two tokens that stay on the same line. */
function spaceBetween(prev: Item, cur: Item): string {
  const p = prev.role;
  const c = cur.role;
  if (prev.role === null || c === null) return " ";
  if (c === "comma" || c === "semi" || c === "close" || c === "dot" || c === "litClose" || c === "litOpen") return "";
  if (p === "open" || p === "dot" || p === "unary" || p === "litOpen") return "";
  if (c === "open") return cur.text === "(" ? (p === "word" && !prev.keyword) || p === "close" ? "" : " " : p === "word" || p === "close" ? "" : " ";
  return " ";
}

function isCloser(item: Item | undefined): boolean {
  return item?.role === "close" || item?.role === "blockClose" || item?.role === "litClose";
}

class Layout {
  private readonly lines: string[] = [];
  private current: string | null = null;
  private block = 0;
  private cont = 0;

  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  private needsNewline(items: readonly Item[], i: number): boolean {
    const item = items[i];
    const prev = items[i - 1];
    if (prev === undefined) return true;
    if (item.role === null) return item.newlines > 0;
    if (prev.isLineComment || item.role === "blockClose" || prev.role === "blockOpen" || prev.role === "blockClose") return true;
    if (item.role === "blockOpen") return false;
    if (prev.role === "semi" && this.cont === 0) return true;
    return item.newlines > 0;
  }

  private indent(extra: number): string {
    return "\t".repeat(Math.max(0, this.block + this.cont + extra));
  }

  private startLine(items: readonly Item[], i: number): void {
    const item = items[i];
    const prev = items[i - 1];
    if (this.current !== null) this.lines.push(this.current);
    const suppressBlanks = prev === undefined || prev.role === "blockOpen" || item.role === "blockClose";
    const blanks = suppressBlanks ? 0 : Math.min(Math.max(item.newlines - 1, 0), 2);
    for (let b = 0; b < blanks; b++) this.lines.push("");
    const dedent = item.role === null && isCloser(items[i + 1]) ? -1 : 0;
    this.current = `${this.indent(dedent)}${this.render(item)}`;
  }

  private render(item: Item): string {
    return item.isLineComment ? item.text.trimEnd() : item.text;
  }

  private append(items: readonly Item[], i: number): void {
    const item = items[i];
    const prev = items[i - 1];
    const gap = item.role === null ? this.commentGap(prev, item) : spaceBetween(prev, item);
    this.current = `${this.current ?? ""}${gap}${this.render(item)}`;
  }

  private commentGap(prev: Item, item: Item): string {
    const original = this.source.slice(prev.end, item.start);
    return /^ +$/.test(original) ? original : " ";
  }

  private track(item: Item): void {
    if (item.role === "open" || item.role === "litOpen") this.cont++;
    else if (item.role === "close" || item.role === "litClose") this.cont--;
    else if (item.role === "blockOpen") this.block++;
    else if (item.role === "blockClose") this.block--;
  }

  run(items: readonly Item[]): string[] {
    items.forEach((item, i) => {
      if (isCloser(item) && item.role !== null) this.track(item);
      if (this.needsNewline(items, i)) this.startLine(items, i);
      else this.append(items, i);
      if (!isCloser(item)) this.track(item);
    });
    if (this.current !== null) this.lines.push(this.current);
    while (this.lines.length > 0 && this.lines[this.lines.length - 1] === "") this.lines.pop();
    return this.lines;
  }
}

export function formatBml(source: string): string {
  const parsed = parse(source);
  if (parsed.diagnostics.some((d) => d.severity === "error")) return source;
  const items = buildItems(source, parsed.tokens, parsed.comments);
  if (items.length === 0) return source;
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  return `${new Layout(source).run(items).join(eol)}${eol}`;
}
