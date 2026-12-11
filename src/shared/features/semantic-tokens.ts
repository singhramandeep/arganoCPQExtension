// Semantic tokens: parameters, _system_* variables, _t/_l commerce attributes, and deprecated functions.

import { walk } from "../analysis.ts";
import type { ScriptContext } from "../script-context.ts";

export const SEMANTIC_TOKEN_TYPES = ["parameter", "variable", "property", "function"] as const;
export const SEMANTIC_TOKEN_MODIFIERS = ["readonly", "defaultLibrary", "deprecated"] as const;

export type SemanticKind = "parameter" | "system" | "attribute" | "deprecatedFunction";

export interface BmlSemanticToken {
  start: number;
  length: number;
  tokenType: SemanticKind;
}

const COMMERCE_ATTR_RE = /_(t|l)$/i;

export function semanticTokensOf(ctx: ScriptContext): BmlSemanticToken[] {
  const paramNames = new Set((ctx.meta?.parameters ?? []).map((p) => p.name));
  const tokens: BmlSemanticToken[] = [];

  walk(ctx.program, (node) => {
    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      const fn = ctx.catalog.lookup(node.callee.name);
      if (fn?.deprecated) {
        tokens.push({ start: node.callee.start, length: node.callee.end - node.callee.start, tokenType: "deprecatedFunction" });
      }
      return;
    }
    if (node.kind !== "Identifier") return;
    const name = node.name;
    const length = node.end - node.start;
    if (paramNames.has(name)) {
      tokens.push({ start: node.start, length, tokenType: "parameter" });
    } else if (name.startsWith("_system_") || (name.startsWith("_") && !COMMERCE_ATTR_RE.test(name))) {
      tokens.push({ start: node.start, length, tokenType: "system" });
    } else if (COMMERCE_ATTR_RE.test(name) || ctx.index.lookupCommerceAttribute(ctx.path, name) !== undefined) {
      tokens.push({ start: node.start, length, tokenType: "attribute" });
    }
  });

  tokens.sort((a, b) => a.start - b.start);
  const deduped: BmlSemanticToken[] = [];
  for (const t of tokens) {
    if (deduped.length === 0 || deduped[deduped.length - 1].start !== t.start) deduped.push(t);
  }
  return deduped;
}

/** Maps semantic kind to (tokenTypeIndex, tokenModifiersBitmask) matching SEMANTIC_TOKEN_TYPES/MODIFIERS. */
export function semanticTokenEncoding(kind: SemanticKind): { typeIndex: number; modifierMask: number } {
  switch (kind) {
    case "parameter":
      return { typeIndex: 0, modifierMask: 0 };
    case "system":
      return { typeIndex: 1, modifierMask: (1 << 0) | (1 << 1) }; // readonly | defaultLibrary
    case "attribute":
      return { typeIndex: 2, modifierMask: 0 };
    case "deprecatedFunction":
      return { typeIndex: 3, modifierMask: 1 << 2 }; // deprecated
  }
}
