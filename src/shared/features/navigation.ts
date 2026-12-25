// Go to definition, find references, highlights and rename of local variables and parameters.

import { assignedNames, usedVariableNames } from "../analysis.ts";
import { isReserved } from "../keywords.ts";
import type { ScriptContext } from "../script-context.ts";
import { libraryPrefix, symbolAt, variableOccurrences } from "../symbols.ts";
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

function isParameter(ctx: ScriptContext, name: string): boolean {
  return (ctx.parameterNames ?? []).includes(name);
}

/** A local variable assigned in this script, or a declared parameter. Commerce attributes are neither. */
function isLocal(ctx: ScriptContext, name: string): boolean {
  return assignedNames(ctx.program).has(name) || isParameter(ctx, name);
}

function isRenamable(ctx: ScriptContext, name: string): boolean {
  return isLocal(ctx, name) && !name.startsWith("_");
}

export function prepareRename(ctx: ScriptContext, offset: number): RenameTarget | null {
  const symbol = symbolAt(ctx.program, offset);
  if (symbol?.type !== "variable" || !isRenamable(ctx, symbol.name)) return null;
  return { start: symbol.start, end: symbol.end, placeholder: symbol.name };
}

/** Every use of the local variable or parameter under the cursor, for highlighting and multi-cursor selection. */
export function highlightsAt(ctx: ScriptContext, offset: number): { start: number; end: number }[] {
  const symbol = symbolAt(ctx.program, offset);
  if (symbol?.type !== "variable" || !isLocal(ctx, symbol.name)) return [];
  return variableOccurrences(ctx.program, symbol.name);
}

function usedNames(ctx: ScriptContext): Set<string> {
  // A query reads a variable by its name in the text.
  const names = new Set([...(ctx.parameterNames ?? []), ...usedVariableNames(ctx.program)]);
  walk(ctx.program, (node) => {
    if (node.kind === "Identifier") names.add(node.name);
  });
  return names;
}

/** Why a variable of this script cannot get this name; null when it can. */
export function newNameProblem(ctx: ScriptContext, newName: string): string | null {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName)) return `'${newName}' is not a valid variable name.`;
  if (isReserved(newName) || libraryPrefix(newName) !== null) return `'${newName}' is a reserved word.`;
  return usedNames(ctx).has(newName) ? `'${newName}' is already used in this script.` : null;
}

/** `// PARAM: name` and `// PARAM: name (type)` lines of a script that declares its parameters in its header. */
function headerParameterEdits(source: string, name: string, newName: string): TextEdit[] {
  const pattern = new RegExp(`^(// PARAM: ?)${name}(?=\\s*(?:\\(|$))`, "gm");
  return [...source.matchAll(pattern)].map((match) => {
    const start = (match.index ?? 0) + match[1].length;
    return { start, end: start + name.length, newText: newName };
  });
}

/** Span of the JSON array under `key` (brackets included), found by bracket depth outside strings. */
function arraySpanOf(text: string, key: string): { start: number; end: number } | null {
  const keyMatch = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(text);
  if (keyMatch === null) return null;
  const open = keyMatch.index + keyMatch[0].length - 1;
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) return { start: open, end: i + 1 };
  }
  return null;
}

/** Edits that rename the declaration of parameter `oldName` in a script's `-meta.json`, and nothing else. */
export function metaParameterEdits(metaText: string, oldName: string, newName: string): TextEdit[] {
  const list = arraySpanOf(metaText, "parameters");
  if (list === null) return [];
  const inList = metaText.slice(list.start, list.end);
  const edits: TextEdit[] = [];
  for (const match of inList.matchAll(/"name"\s*:\s*"([^"\\]*)"/g)) {
    if (match[1] !== oldName) continue;
    const start = list.start + (match.index ?? 0) + match[0].length - 1 - match[1].length;
    edits.push({ start, end: start + oldName.length, newText: newName });
  }
  return edits;
}

export const NOT_RENAMABLE_MESSAGE = "Only local variables and parameters of this script can be renamed.";

export interface RenameResult {
  /** Edits in the script itself. */
  edits: TextEdit[];
  /** Edits to the script's `-meta.json`, only when a parameter is renamed. */
  metaEdits: TextEdit[];
}

/**
 * Edits to rename the local variable or parameter at `offset`, or a message explaining why that is not possible.
 * `metaText` is the script's `-meta.json` text (null when there is none or it could not be read).
 */
export function renameAt(ctx: ScriptContext, offset: number, newName: string, metaText: string | null): RenameResult | string {
  const target = prepareRename(ctx, offset);
  if (target === null) return NOT_RENAMABLE_MESSAGE;
  const problem = newName === target.placeholder ? null : newNameProblem(ctx, newName);
  if (problem !== null) return problem;
  const parameter = isParameter(ctx, target.placeholder);
  if (parameter && ctx.meta !== null && metaText === null) return "The script's -meta.json could not be read, so the parameter was not renamed.";
  const metaEdits = parameter && metaText !== null ? metaParameterEdits(metaText, target.placeholder, newName) : [];
  if (parameter && ctx.meta !== null && metaEdits.length === 0) return `The -meta.json does not declare '${target.placeholder}', so it was not renamed.`;
  const occurrences = variableOccurrences(ctx.program, target.placeholder).map((span) => ({ ...span, newText: newName }));
  return { edits: parameter ? [...occurrences, ...headerParameterEdits(ctx.source, target.placeholder, newName)] : occurrences, metaEdits };
}
