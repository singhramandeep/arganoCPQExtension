// Lexer for BML. Comments are collected separately; every problem becomes a diagnostic.

import type { Diagnostic } from "./diagnostics.ts";

export type TokenKind = "ident" | "number" | "string" | "punct" | "eof";

export interface Token {
  kind: TokenKind;
  /** Raw source text (strings include their quotes). */
  text: string;
  start: number;
  end: number;
}

export interface Comment {
  /** Raw source text including the comment markers. */
  text: string;
  start: number;
  end: number;
  block: boolean;
}

export interface LexResult {
  tokens: Token[];
  comments: Comment[];
  diagnostics: Diagnostic[];
}

// Longest match first. `!=`, `&&`, `||`, `!` are not BML; they are lexed so the parser can flag them.
const PUNCTUATION = [
  "==", "<>", "<=", ">=", "!=", "&&", "||",
  "(", ")", "{", "}", "[", "]", ",", ";", ".", "=", "+", "-", "*", "/", "%", "<", ">", "!",
];

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const DIGIT = /[0-9]/;

function syntaxError(message: string, start: number, end: number): Diagnostic {
  return { code: "syntax", severity: "error", message, start, end };
}

function readString(source: string, start: number): { end: number; terminated: boolean } {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") i += 2;
    else if (ch === '"') return { end: i + 1, terminated: true };
    else i++;
  }
  return { end: source.length, terminated: false };
}

/** Reads `12`, `1.5` and `.01` (a leading dot is only a number when a digit follows). */
function readNumber(source: string, start: number): number {
  let i = start;
  while (i < source.length && DIGIT.test(source[i])) i++;
  if (source[i] === "." && DIGIT.test(source[i + 1] ?? "")) {
    i++;
    while (i < source.length && DIGIT.test(source[i])) i++;
  }
  return i;
}

function matchPunctuation(source: string, at: number): string | undefined {
  return PUNCTUATION.find((p) => source.startsWith(p, at));
}

export function lex(source: string): LexResult {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  const diagnostics: Diagnostic[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === "/" && source[i + 1] === "/") {
      let end = source.indexOf("\n", i);
      if (end === -1) end = source.length;
      if (source[end - 1] === "\r") end--;
      comments.push({ text: source.slice(i, end), start: i, end, block: false });
      i = end;
    } else if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      const end = close === -1 ? source.length : close + 2;
      if (close === -1) diagnostics.push(syntaxError("Unterminated block comment", i, end));
      comments.push({ text: source.slice(i, end), start: i, end, block: true });
      i = end;
    } else if (ch === '"') {
      const { end, terminated } = readString(source, i);
      if (!terminated) diagnostics.push(syntaxError("Unterminated string literal", i, end));
      tokens.push({ kind: "string", text: source.slice(i, end), start: i, end });
      i = end;
    } else if (DIGIT.test(ch) || (ch === "." && DIGIT.test(source[i + 1] ?? ""))) {
      const end = readNumber(source, i);
      tokens.push({ kind: "number", text: source.slice(i, end), start: i, end });
      i = end;
    } else if (IDENT_START.test(ch)) {
      let end = i + 1;
      while (end < source.length && IDENT_PART.test(source[end])) end++;
      tokens.push({ kind: "ident", text: source.slice(i, end), start: i, end });
      i = end;
    } else {
      const punct = matchPunctuation(source, i);
      if (punct === undefined) {
        diagnostics.push(syntaxError(`Unexpected character '${ch}'`, i, i + 1));
        i++;
      } else {
        tokens.push({ kind: "punct", text: punct, start: i, end: i + punct.length });
        i += punct.length;
      }
    }
  }
  tokens.push({ kind: "eof", text: "", start: source.length, end: source.length });
  return { tokens, comments, diagnostics };
}

/** Value of a string token without quotes, with `\"` and `\\` resolved. */
export function stringValue(token: Token): string {
  const body = token.text.endsWith('"') && token.text.length > 1 ? token.text.slice(1, -1) : token.text.slice(1);
  return body.replace(/\\(.)/g, "$1");
}
