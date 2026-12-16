// Pure script complexity & size analyzer (cyclomatic complexity, nesting depth, line count, bmql-in-loop).

import { childrenOf } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { Program } from "./ast.ts";

export interface ScriptMetrics {
  cyclomaticComplexity: number;
  maxNestingDepth: number;
  lineCount: number;
  bmqlInLoopOffsets: { start: number; end: number }[];
}

export const MAX_CYCLOMATIC_COMPLEXITY = 15;
export const MAX_NESTING_DEPTH = 4;
export const MAX_LINE_COUNT = 300;

interface ComplexityFrame {
  node: AstNode;
  depth: number;
  inLoop: boolean;
}

function pushChildren(stack: ComplexityFrame[], node: AstNode, depth: number, inLoop: boolean): void {
  const children = childrenOf(node);
  for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i], depth, inLoop });
}

function pushControlFlow(stack: ComplexityFrame[], node: AstNode, depth: number, inLoop: boolean): { addedComplexity: number; nextDepth: number } | null {
  if (node.kind === "If") {
    const nextDepth = depth + 1;
    if (node.alternate !== null) stack.push({ node: node.alternate, depth: nextDepth, inLoop });
    for (let i = node.branches.length - 1; i >= 0; i--) {
      stack.push({ node: node.branches[i].body, depth: nextDepth, inLoop });
      stack.push({ node: node.branches[i].condition, depth: nextDepth, inLoop });
    }
    return { addedComplexity: node.branches.length, nextDepth };
  }
  if (node.kind === "For" || node.kind === "While") {
    const nextDepth = depth + 1;
    stack.push({ node: node.body, depth: nextDepth, inLoop: true });
    stack.push({ node: node.kind === "For" ? node.iterable : node.condition, depth, inLoop });
    return { addedComplexity: 1, nextDepth };
  }
  return null;
}

export function calculateComplexity(program: Program, source: string): ScriptMetrics {
  let cyclomaticComplexity = 1;
  let maxNestingDepth = 0;
  const bmqlInLoopOffsets: { start: number; end: number }[] = [];
  const stack: ComplexityFrame[] = [{ node: program, depth: 0, inLoop: false }];

  while (stack.length > 0) {
    const { node, depth, inLoop } = stack.pop()!;
    const cf = pushControlFlow(stack, node, depth, inLoop);
    if (cf !== null) {
      cyclomaticComplexity += cf.addedComplexity;
      if (cf.nextDepth > maxNestingDepth) maxNestingDepth = cf.nextDepth;
      continue;
    }
    if (node.kind === "Binary" && (node.operator === "and" || node.operator === "or")) cyclomaticComplexity += 1;
    if (inLoop && node.kind === "Call" && node.callee.kind === "Identifier" && node.callee.name.toLowerCase() === "bmql") {
      bmqlInLoopOffsets.push({ start: node.start, end: node.end });
    }
    pushChildren(stack, node, depth, inLoop);
  }

  const lineCount = source === "" ? 0 : source.split(/\r?\n/).length;
  return { cyclomaticComplexity, maxNestingDepth, lineCount, bmqlInLoopOffsets };
}
