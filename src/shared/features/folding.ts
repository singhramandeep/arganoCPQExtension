// Folding ranges: { ... } blocks, multi-line /* ... */ comments, and // region ... // endregion sections.

import { walk } from "../analysis.ts";
import { buildLineStarts, lineOf } from "../lines.ts";
import type { ScriptContext } from "../script-context.ts";

export interface BmlFoldingRange {
  startLine: number;
  endLine: number;
  kind: "block" | "comment" | "region";
}

export function foldingRangesOf(ctx: ScriptContext): BmlFoldingRange[] {
  const lineStarts = buildLineStarts(ctx.source);
  const ranges: BmlFoldingRange[] = [];

  walk(ctx.program, (node) => {
    if (node.kind !== "Block") return;
    const startLine = lineOf(lineStarts, node.start);
    const endLine = lineOf(lineStarts, Math.max(node.start, node.end - 1));
    if (endLine > startLine) ranges.push({ startLine, endLine, kind: "block" });
  });

  const regionStack: number[] = [];
  for (const comment of ctx.parsed.comments) {
    const startLine = lineOf(lineStarts, comment.start);
    const endLine = lineOf(lineStarts, Math.max(comment.start, comment.end - 1));
    if (comment.block && endLine > startLine) {
      ranges.push({ startLine, endLine, kind: "comment" });
    } else if (!comment.block) {
      const text = ctx.source.slice(comment.start, comment.end).trim();
      if (/^\/\/\s*#?region\b/i.test(text)) regionStack.push(startLine);
      else if (/^\/\/\s*#?endregion\b/i.test(text) && regionStack.length > 0) {
        const regionStart = regionStack.pop()!;
        if (startLine > regionStart) ranges.push({ startLine: regionStart, endLine: startLine, kind: "region" });
      }
    }
  }

  return ranges;
}
