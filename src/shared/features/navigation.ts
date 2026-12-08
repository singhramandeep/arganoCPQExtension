// Go to definition, find references and rename of local variables.

import { assignedNames } from "../analysis.ts";
import { isReserved } from "../keywords.ts";
import type { ScriptContext } from "../script-context.ts";
import { symbolAt, variableOccurrences } from "../symbols.ts";
import type { Symbol } from "../symbols.ts";
import { walk } from "../analysis.ts";

export interface Location {
  path: string;
  start: number;
  end: number;
}

export interface TextEdit {
  start: number;
  end: number;
  newText: string;
}

export interface RenameTarget {
  start: number;
  end: number;
  placeholder: string;
}

function librarySymbol(symbol: Symbol | null): symbol is Extract<Symbol, { type: "library" }> {
  return symbol?.type === "library";
}

function firstAssignment(ctx: ScriptContext, name: string): { start: number; end: number } | null {
  let found: { start: number; end: number } | null = null;
  walk(ctx.program, (node) => {
    if (found !== null) return;
    if (node.kind === "Assign" && node.target.kind === "Identifier" && node.target.name === name) found = { start: node.target.start, end: node.target.end };
    if (node.kind === "For" && node.variable.name === name) found = { start: node.variable.start, end: node.variable.end };
  });
  return found;
}

export function definitionAt(ctx: ScriptContext, offset: number): Location[] {
  const symbol = symbolAt(ctx.program, offset);
  if (librarySymbol(symbol)) {
    const target = ctx.index.resolve(ctx.path, symbol.kind, symbol.name);
    return target === undefined ? [] : [{ path: target.codePath, start: 0, end: 0 }];
  }
  if (symbol?.type !== "variable") return [];
  const span = firstAssignment(ctx, symbol.name);
  return span === null ? [] : [{ path: ctx.path, ...span }];
}

export function referencesAt(ctx: ScriptContext, offset: number, includeDeclaration: boolean): Location[] {
  const symbol = symbolAt(ctx.program, offset);
  if (librarySymbol(symbol)) {
    const target = ctx.index.resolve(ctx.path, symbol.kind, symbol.name);
    if (target === undefined) return [];
    const sites = ctx.index.referencesTo(target).map((s) => ({ path: s.path, start: s.nameStart, end: s.nameEnd }));
    return includeDeclaration ? [{ path: target.codePath, start: 0, end: 0 }, ...sites] : sites;
  }
  if (symbol?.type !== "variable") return [];
  return variableOccurrences(ctx.program, symbol.name).map((span) => ({ path: ctx.path, ...span }));
}

function isRenamable(ctx: ScriptContext, name: string): boolean {
  const isParameter = (ctx.parameterNames ?? []).includes(name);
  return assignedNames(ctx.program).has(name) && !isParameter && !name.startsWith("_");
}

export function prepareRename(ctx: ScriptContext, offset: number): RenameTarget | null {
  const symbol = symbolAt(ctx.program, offset);
  if (symbol?.type !== "variable" || !isRenamable(ctx, symbol.name)) return null;
  return { start: symbol.start, end: symbol.end, placeholder: symbol.name };
}

function usedNames(ctx: ScriptContext): Set<string> {
  const names = new Set(ctx.parameterNames ?? []);
  walk(ctx.program, (node) => {
    if (node.kind === "Identifier") names.add(node.name);
  });
  return names;
}

/** Edits to rename the local variable at `offset`, or a message explaining why that is not possible. */
export function renameAt(ctx: ScriptContext, offset: number, newName: string): TextEdit[] | string {
  const target = prepareRename(ctx, offset);
  if (target === null) return "Only local variables assigned in this script can be renamed.";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName)) return `'${newName}' is not a valid variable name.`;
  if (isReserved(newName)) return `'${newName}' is a reserved word.`;
  if (newName !== target.placeholder && usedNames(ctx).has(newName)) return `'${newName}' is already used in this script.`;
  return variableOccurrences(ctx.program, target.placeholder).map((span) => ({ ...span, newText: newName }));
}
