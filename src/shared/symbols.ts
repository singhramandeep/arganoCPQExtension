// What is under the cursor: a built-in function call, a util/commerce library call, or a variable.

import { walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { CallExpression, Identifier, Program } from "./ast.ts";
import type { Token } from "./lexer.ts";
import type { ScriptKind } from "./pathing.ts";

export type Symbol =
  | { type: "builtin"; name: string; start: number; end: number }
  | { type: "library"; kind: ScriptKind; name: string; start: number; end: number; call: CallExpression | null }
  | { type: "member"; name: string; start: number; end: number }
  | { type: "variable"; name: string; start: number; end: number };

export function libraryPrefix(name: string): ScriptKind | null {
  const lower = name.toLowerCase();
  return lower === "util" || lower === "commerce" ? lower : null;
}

function contains(node: { start: number; end: number }, offset: number): boolean {
  return node.start <= offset && offset <= node.end;
}

function classifyIdentifier(node: Identifier, parent: AstNode | null): Symbol | null {
  if (node.name === "") return null;
  if (parent?.kind === "Call" && parent.callee === node) return { type: "builtin", name: node.name, start: node.start, end: node.end };
  if (parent?.kind === "Member" && parent.object === node && libraryPrefix(node.name) !== null) return null;
  return { type: "variable", name: node.name, start: node.start, end: node.end };
}

/** The symbol whose name covers `offset` (the end of a name counts, so a cursor right after it still matches). */
export function symbolAt(program: Program, offset: number): Symbol | null {
  let found: Symbol | null = null;
  walk(program, (node, parent) => {
    if (found !== null) return;
    if (node.kind === "Member" && node.object.kind === "Identifier" && contains(node.property, offset)) {
      const kind = libraryPrefix(node.object.name);
      if (kind !== null) {
        const call = parent?.kind === "Call" && parent.callee === node ? parent : null;
        found = { type: "library", kind, name: node.property.name, start: node.property.start, end: node.property.end, call };
      } else if (node.property.name !== "") {
        found = { type: "member", name: node.property.name, start: node.property.start, end: node.property.end };
      }
    } else if (node.kind === "Identifier" && contains(node, offset)) found = classifyIdentifier(node, parent);
  });
  return found;
}

/** Every place the variable `name` is used (BML scope is flat per script). Names are case-sensitive. */
export function variableOccurrences(program: Program, name: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  walk(program, (node, parent) => {
    if (node.kind === "Identifier" && node.name === name && classifyIdentifier(node, parent)?.type === "variable") spans.push({ start: node.start, end: node.end });
  });
  return spans;
}

export interface CallContext {
  call: CallExpression;
  /** Zero-based index of the argument the cursor is in. */
  activeParameter: number;
}

/** The innermost call whose parentheses contain `offset`. */
export function enclosingCall(program: Program, tokens: readonly Token[], offset: number): CallContext | null {
  let best: CallExpression | null = null;
  walk(program, (node) => {
    if (node.kind !== "Call") return;
    const open = openParen(tokens, node);
    if (open === undefined || offset <= open.start) return;
    const last = tokens.find((t) => t.end === node.end);
    const limit = last?.text === ")" ? last.start : node.end;
    if (offset > limit) return;
    if (best === null || node.start >= best.start) best = node;
  });
  if (best === null) return null;
  return { call: best, activeParameter: commasBefore(tokens, best, offset) };
}

function openParen(tokens: readonly Token[], call: CallExpression): Token | undefined {
  return tokens.find((t) => t.text === "(" && t.start >= call.callee.end);
}

function commasBefore(tokens: readonly Token[], call: CallExpression, offset: number): number {
  const open = openParen(tokens, call);
  let depth = 0;
  let commas = 0;
  for (const token of tokens) {
    if (open === undefined || token.start <= open.start) continue;
    if (token.start >= offset) break;
    if (token.text === "(" || token.text === "[" || token.text === "{") depth++;
    else if (token.text === ")" || token.text === "]" || token.text === "}") depth--;
    else if (token.text === "," && depth === 0) commas++;
  }
  return commas;
}
