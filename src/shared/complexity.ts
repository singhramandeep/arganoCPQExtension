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

export function calculateComplexity(program: Program, source: string): ScriptMetrics {
  let cyclomaticComplexity = 1;
  let maxNestingDepth = 0;
  const bmqlInLoopOffsets: { start: number; end: number }[] = [];

  function visit(node: AstNode, depth: number, inLoop: boolean): void {
    if (node.kind === "If") {
      cyclomaticComplexity += node.branches.length;
      const nextDepth = depth + 1;
      if (nextDepth > maxNestingDepth) maxNestingDepth = nextDepth;
      for (const branch of node.branches) {
        visit(branch.condition, nextDepth, inLoop);
        visit(branch.body, nextDepth, inLoop);
      }
      if (node.alternate !== null) visit(node.alternate, nextDepth, inLoop);
      return;
    }

    if (node.kind === "For" || node.kind === "While") {
      cyclomaticComplexity += 1;
      const nextDepth = depth + 1;
      if (nextDepth > maxNestingDepth) maxNestingDepth = nextDepth;
      if (node.kind === "For") {
        visit(node.iterable, depth, inLoop);
        visit(node.body, nextDepth, true);
      } else {
        visit(node.condition, depth, inLoop);
        visit(node.body, nextDepth, true);
      }
      return;
    }

    if (node.kind === "Binary" && (node.operator === "and" || node.operator === "or")) {
      cyclomaticComplexity += 1;
    }

    if (
      inLoop &&
      node.kind === "Call" &&
      node.callee.kind === "Identifier" &&
      node.callee.name.toLowerCase() === "bmql"
    ) {
      bmqlInLoopOffsets.push({ start: node.start, end: node.end });
    }

    for (const child of childrenOf(node)) visit(child, depth, inLoop);
  }

  visit(program, 0, false);
  const lineCount = source === "" ? 0 : source.split(/\r?\n/).length;
  return { cyclomaticComplexity, maxNestingDepth, lineCount, bmqlInLoopOffsets };
}
