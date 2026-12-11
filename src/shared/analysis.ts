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
  visit(node, parent);
  for (const child of childrenOf(node)) walk(child, visit, node);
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

interface NameBinding {
  name: string;
  /** Offset from which the name is available (must be strictly before a read). */
  start: number;
  scopeStart: number;
  scopeEnd: number;
}

function blockRanges(program: Program): { start: number; end: number }[] {
  const blocks: { start: number; end: number }[] = [];
  walk(program, (node) => {
    if (node.kind === "Block") blocks.push({ start: node.start, end: node.end });
  });
  return blocks;
}

function innermostBlock(blocks: { start: number; end: number }[], pos: number): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  for (const b of blocks) {
    if (b.start <= pos && pos < b.end && (best === null || b.start >= best.start)) best = b;
  }
  return best;
}

function nameBindings(program: Program): NameBinding[] {
  const blocks = blockRanges(program);
  const out: NameBinding[] = [];
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      const scope = innermostBlock(blocks, node.start) ?? { start: program.start, end: program.end };
      out.push({ name: node.target.name, start: node.target.start, scopeStart: scope.start, scopeEnd: scope.end });
    }
    if (node.kind === "For" && node.variable.name !== "") {
      out.push({ name: node.variable.name, start: node.variable.start, scopeStart: node.body.start, scopeEnd: node.body.end });
    }
  });
  return out;
}

/** True when `name` is assigned (or bound by `for`) in an enclosing scope strictly before `offset`. */
export function isAssignedBefore(program: Program, name: string, offset: number): boolean {
  return nameBindings(program).some(
    (b) => b.name === name && b.start < offset && b.scopeStart <= offset && offset < b.scopeEnd,
  );
}

/** Identifier nodes that are read as variables (not assigned, not called, not a member property or library prefix). */
export function readIdentifiers(program: Program): Identifier[] {
  const reads: Identifier[] = [];
  walk(program, (node, parent) => {
    if (node.kind !== "Identifier" || node.name === "") return;
    if (parent?.kind === "Assign" && parent.target === node) return;
    if (parent?.kind === "For" && parent.variable === node) return;
    if (parent?.kind === "Call" && parent.callee === node) return;
    if (parent?.kind === "Member" && parent.object === node && libraryKind(node.name) !== null) return;
    reads.push(node);
  });
  return reads;
}
