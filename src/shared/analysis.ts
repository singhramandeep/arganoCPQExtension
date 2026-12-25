// Read-only analysis helpers over the BML AST.

import type { Expression, Identifier, Program, Statement } from "./ast.ts";
import type { ScriptKind } from "./pathing.ts";

export type AstNode = Program | Statement | Expression;

export interface LibraryCall {
  kind: ScriptKind;
  /** Script variable name as written (case preserved). */
  name: string;
  nameStart: number;
  nameEnd: number;
  start: number;
  end: number;
  argCount: number;
}

export interface DirectCall {
  name: string;
  nameStart: number;
  nameEnd: number;
  start: number;
  end: number;
  argCount: number;
}

export function childrenOf(node: AstNode): AstNode[] {
  switch (node.kind) {
    case "Program":
    case "Block":
      return node.body;
    case "Member":
      return [node.object];
    case "Index":
      return [node.object, node.index];
    case "Call":
      return [node.callee, ...node.args];
    case "Unary":
      return [node.operand];
    case "Binary":
      return [node.left, node.right];
    case "ArrayAlloc":
      return node.dimensions;
    case "ArrayLiteral":
      return node.elements;
    case "Assign":
      return [node.target, node.value];
    case "ExpressionStatement":
    case "Print":
      return [node.expression];
    case "Return":
      return node.value === null ? [] : [node.value];
    case "If":
      return [...node.branches.flatMap((b) => [b.condition, b.body]), ...(node.alternate === null ? [] : [node.alternate])];
    case "For":
      return [node.variable, node.iterable, node.body];
    case "While":
      return [node.condition, node.body];
    default:
      return [];
  }
}

export function walk(node: AstNode, visit: (node: AstNode, parent: AstNode | null) => void, parent: AstNode | null = null): void {
  const stack: { node: AstNode; parent: AstNode | null }[] = [{ node, parent }];
  while (stack.length > 0) {
    const current = stack.pop()!;
    visit(current.node, current.parent);
    const children = childrenOf(current.node);
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i], parent: current.node });
    }
  }
}

function libraryKind(name: string): ScriptKind | null {
  const lower = name.toLowerCase();
  return lower === "util" || lower === "commerce" ? lower : null;
}

export function libraryCalls(program: Program): LibraryCall[] {
  const calls: LibraryCall[] = [];
  walk(program, (node) => {
    if (node.kind !== "Call" || node.callee.kind !== "Member" || node.callee.object.kind !== "Identifier") return;
    const kind = libraryKind(node.callee.object.name);
    if (kind === null) return;
    const property = node.callee.property;
    calls.push({
      kind,
      name: property.name,
      nameStart: property.start,
      nameEnd: property.end,
      start: node.start,
      end: node.end,
      argCount: node.args.length,
    });
  });
  return calls;
}

export function directCalls(program: Program): DirectCall[] {
  const calls: DirectCall[] = [];
  walk(program, (node) => {
    if (node.kind !== "Call" || node.callee.kind !== "Identifier") return;
    calls.push({
      name: node.callee.name,
      nameStart: node.callee.start,
      nameEnd: node.callee.end,
      start: node.start,
      end: node.end,
      argCount: node.args.length,
    });
  });
  return calls;
}

/** Names that are defined by a plain assignment or as a loop variable (BML scope is flat per script). */
export function assignedNames(program: Program): Set<string> {
  const names = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier") names.add(node.target.name);
    if (node.kind === "For" && node.variable.name !== "") names.add(node.variable.name);
  });
  return names;
}

/** `wanted`, or `wanted2`, `wanted3` and so on when the script already has that name. */
export function freeName(program: Program, wanted: string): string {
  const taken = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "Identifier") taken.add(node.name);
  });
  let name = wanted;
  for (let n = 2; taken.has(name); n++) name = `${wanted}${n}`;
  return name;
}

interface NameBinding {
  name: string;
  /** Offset from which the name is available (must be strictly before a read). */
  start: number;
  scopeStart: number;
  scopeEnd: number;
}

const bindingCache = new WeakMap<Program, Map<string, NameBinding[]>>();

function indexNameBindings(program: Program): Map<string, NameBinding[]> {
  const cached = bindingCache.get(program);
  if (cached !== undefined) return cached;
  const byName = new Map<string, NameBinding[]>();
  const add = (binding: NameBinding): void => {
    const list = byName.get(binding.name);
    if (list !== undefined) list.push(binding);
    else byName.set(binding.name, [binding]);
  };
  const rootScope = { start: program.start, end: program.end };
  const stack: { node: AstNode; scope: { start: number; end: number } }[] = [{ node: program, scope: rootScope }];
  while (stack.length > 0) {
    const { node, scope } = stack.pop()!;
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      add({ name: node.target.name, start: node.target.start, scopeStart: scope.start, scopeEnd: scope.end });
    }
    if (node.kind === "For" && node.variable.name !== "") {
      add({ name: node.variable.name, start: node.variable.start, scopeStart: node.body.start, scopeEnd: node.body.end });
    }
    const childScope = node.kind === "Block" ? { start: node.start, end: node.end } : scope;
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i], scope: childScope });
    }
  }
  bindingCache.set(program, byName);
  return byName;
}

/** True when `name` is assigned (or bound by `for`) in an enclosing scope strictly before `offset`. */
export function isAssignedBefore(program: Program, name: string, offset: number): boolean {
  const list = indexNameBindings(program).get(name);
  if (list === undefined) return false;
  return list.some((b) => b.start < offset && b.scopeStart <= offset && offset < b.scopeEnd);
}

/** The variables that text names as `$name`, the way a `bmql` query reads them. */
export function variablesInText(text: string): string[] {
  return variableSpansInText(text).map(({ name }) => name);
}

/** The same variables with the place of each name in the text. */
export function variableSpansInText(text: string): { name: string; start: number; end: number }[] {
  return [...text.matchAll(/\$([A-Za-z_]\w*)/g)].map((match) => ({ name: match[1], start: match.index + 1, end: match.index + match[0].length }));
}

/**
 * The names of all variables a script uses, for "never used" checks: the ones the code reads, and the ones a string names as `$name`.
 * Every string counts, not only the text of a `bmql` call, because a query can take its WHERE clause from a variable.
 */
export function usedVariableNames(program: Program): Set<string> {
  const names = new Set(readIdentifiers(program).map((id) => id.name));
  walk(program, (node) => {
    if (node.kind === "String") for (const name of variablesInText(node.value)) names.add(name);
  });
  return names;
}

/** Identifier nodes that are read as variables (not assigned, not called, not a member property or library prefix). */
export function readIdentifiers(program: Program): Identifier[] {
  return readIdentifiersIn(program);
}

/** The reads inside one node (an expression, a statement or the whole program), by the same rules as `readIdentifiers`. */
export function readIdentifiersIn(root: AstNode): Identifier[] {
  const reads: Identifier[] = [];
  walk(root, (node, parent) => {
    if (node.kind !== "Identifier" || node.name === "") return;
    if (parent?.kind === "Assign" && parent.target === node) return;
    if (parent?.kind === "For" && parent.variable === node) return;
    if (parent?.kind === "Call" && parent.callee === node) return;
    if (parent?.kind === "Member" && parent.object === node && libraryKind(node.name) !== null) return;
    reads.push(node);
  });
  return reads;
}
