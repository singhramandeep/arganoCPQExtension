// Semantic tokens: parameters, _system_* variables, _t/_l commerce attributes (also inside return strings),
// local variables, keywords, and deprecated functions.

import { walk } from "../analysis.ts";
import type { AstNode } from "../analysis.ts";
import type { Identifier, MemberExpression } from "../ast.ts";
import { KEYWORDS } from "../keywords.ts";
import { returnStringWrites } from "../return-strings.ts";
import type { ScriptContext } from "../script-context.ts";
import { libraryPrefix } from "../symbols.ts";

export const SEMANTIC_TOKEN_TYPES = ["parameter", "variable", "property", "function", "keyword"] as const;
export const SEMANTIC_TOKEN_MODIFIERS = ["readonly", "defaultLibrary", "deprecated"] as const;

export type SemanticKind = "parameter" | "system" | "local" | "attribute" | "keyword" | "deprecatedFunction";

export interface BmlSemanticToken {
  start: number;
  length: number;
  tokenType: SemanticKind;
}

const COMMERCE_ATTR_RE = /_(t|l)$/i;

function tokenOf(start: number, end: number, tokenType: SemanticKind): BmlSemanticToken {
  return { start, length: end - start, tokenType };
}

/** A name read or written as a plain local: not a call, a property, or a library prefix such as `util`. */
function isLocalName(node: Identifier, parent: AstNode | null): boolean {
  if (node.name === "") return false;
  if (parent?.kind === "Call" && parent.callee === node) return false;
  if (parent?.kind === "Member" && parent.property === node) return false;
  return !(parent?.kind === "Member" && parent.object === node && libraryPrefix(node.name) !== null);
}

/** A `_t`/`_l` name, or a name the Meta file or attributes.json knows as a commerce attribute. */
function isAttributeName(ctx: ScriptContext, name: string): boolean {
  return COMMERCE_ATTR_RE.test(name) || ctx.index.lookupCommerceAttribute(ctx.path, name) !== undefined;
}

function identifierToken(ctx: ScriptContext, node: Identifier, parent: AstNode | null, paramNames: Set<string>): BmlSemanticToken | null {
  const { name } = node;
  if (paramNames.has(name)) return tokenOf(node.start, node.end, "parameter");
  if (name.startsWith("_system_") || (name.startsWith("_") && !COMMERCE_ATTR_RE.test(name))) return tokenOf(node.start, node.end, "system");
  if (isAttributeName(ctx, name)) return tokenOf(node.start, node.end, "attribute");
  return isLocalName(node, parent) ? tokenOf(node.start, node.end, "local") : null;
}

/** `<loopVar>.<attr>`: the property is a Line attribute. `util.` and `commerce.` prefixes are library calls, not attributes. */
function memberPropertyToken(ctx: ScriptContext, node: MemberExpression): BmlSemanticToken | null {
  const { property, object } = node;
  if (property.name === "" || (object.kind === "Identifier" && libraryPrefix(object.name) !== null)) return null;
  return isAttributeName(ctx, property.name) ? tokenOf(property.start, property.end, "attribute") : null;
}

function nodeTokens(ctx: ScriptContext, paramNames: Set<string>): BmlSemanticToken[] {
  const tokens: BmlSemanticToken[] = [];
  walk(ctx.program, (node, parent) => {
    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      const fn = ctx.catalog.lookup(node.callee.name);
      if (fn?.deprecated) tokens.push(tokenOf(node.callee.start, node.callee.end, "deprecatedFunction"));
    } else if (node.kind === "Identifier") {
      const token = identifierToken(ctx, node, parent, paramNames);
      if (token !== null) tokens.push(token);
    } else if (node.kind === "Member") {
      const token = memberPropertyToken(ctx, node);
      if (token !== null) tokens.push(token);
    }
  });
  return tokens;
}

function keywordTokens(ctx: ScriptContext): BmlSemanticToken[] {
  return ctx.parsed.tokens
    .filter((t) => t.kind === "ident" && KEYWORDS.includes(t.text.toLowerCase()))
    .map((t) => tokenOf(t.start, t.end, "keyword"));
}

function returnStringTokens(ctx: ScriptContext): BmlSemanticToken[] {
  return returnStringWrites(ctx.program).map((w) => tokenOf(w.start, w.end, "attribute"));
}

/** One token per start offset, in source order: the first token wins when two rules claim the same name. */
function sortedUnique(tokens: BmlSemanticToken[]): BmlSemanticToken[] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start);
  const deduped: BmlSemanticToken[] = [];
  for (const t of sorted) {
    if (deduped.length === 0 || deduped[deduped.length - 1].start !== t.start) deduped.push(t);
  }
  return deduped;
}

export function semanticTokensOf(ctx: ScriptContext): BmlSemanticToken[] {
  const paramNames = new Set((ctx.meta?.parameters ?? []).map((p) => p.name));
  return sortedUnique([...nodeTokens(ctx, paramNames), ...returnStringTokens(ctx), ...keywordTokens(ctx)]);
}

/** Maps semantic kind to (tokenTypeIndex, tokenModifiersBitmask) matching SEMANTIC_TOKEN_TYPES/MODIFIERS. */
export function semanticTokenEncoding(kind: SemanticKind): { typeIndex: number; modifierMask: number } {
  switch (kind) {
    case "parameter":
      return { typeIndex: 0, modifierMask: 0 };
    case "local":
      return { typeIndex: 1, modifierMask: 0 };
    case "system":
      return { typeIndex: 1, modifierMask: (1 << 0) | (1 << 1) }; // readonly | defaultLibrary
    case "attribute":
      return { typeIndex: 2, modifierMask: 0 };
    case "deprecatedFunction":
      return { typeIndex: 3, modifierMask: 1 << 2 }; // deprecated
    case "keyword":
      return { typeIndex: 4, modifierMask: 0 };
  }
}
