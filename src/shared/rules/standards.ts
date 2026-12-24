import { activePrints, collectedDebugText } from "../debug-prints.ts";
import { walk } from "../analysis.ts";
import { findAppendsOutsideLoops, findLoopStringConcats } from "../code-transforms.ts";
import { calculateComplexity, MAX_CYCLOMATIC_COMPLEXITY, MAX_LINE_COUNT, MAX_NESTING_DEPTH } from "../complexity.ts";
import type { Diagnostic } from "../diagnostics.ts";
import type { ScriptContext } from "../script-context.ts";
import type { Statement } from "../ast.ts";

const JUMPS = new Set(["Return", "Break", "Continue"]);

function unreachableIn(body: Statement[]): Diagnostic[] {
  const jump = body.findIndex((s) => JUMPS.has(s.kind));
  const rest = jump === -1 ? [] : body.slice(jump + 1).filter((s) => s.kind !== "Empty");
  if (rest.length === 0) return [];
  return [{ code: "unreachable-code", severity: "warning", message: "Unreachable code", start: rest[0].start, end: rest[rest.length - 1].end, tag: "unnecessary" }];
}

export function unreachableCodeRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.standards.unreachableCode) return [];
  const result: Diagnostic[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "Program" || node.kind === "Block") result.push(...unreachableIn(node.body));
  });
  return result;
}

export function printStatementRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.standards.printStatement) return [];
  return activePrints(ctx.program).map(({ start, end }) => ({
    code: "print-statement",
    severity: "hint",
    message: "print is meant for debugging; put it behind DEBUG_PRINT = false or remove it before publishing",
    start,
    end,
    data: { start: String(start), end: String(end) },
  }));
}

export function collectedDebugTextRule(ctx: ScriptContext): Diagnostic[] {
  return collectedDebugText(ctx.program).map(({ target }) => ({
    code: "debug-text-collected",
    severity: "warning",
    message: `'${ctx.source.slice(target.start, target.end)}' collects debug text that is printed later; a throwerror before that loses it. Print each message where it happens, inside if (DEBUG_PRINT) { }`,
    start: target.start,
    end: target.end,
  }));
}

export function stringConcatInLoopRule(ctx: ScriptContext): Diagnostic[] {
  return findLoopStringConcats(ctx.program).map((c) => ({
    code: "string-concat-in-loop",
    severity: "warning",
    message: `String concatenation on '${c.target}' inside a loop; use stringbuilder() for better CPQ performance`,
    start: c.start,
    end: c.end,
    data: { target: c.target, start: String(c.start), end: String(c.end) },
  }));
}

export function stringConcatAppendRule(ctx: ScriptContext): Diagnostic[] {
  return findAppendsOutsideLoops(ctx.program).map((site) => ({
    code: "string-concat-append",
    severity: "warning",
    message: `String '${site.target ?? ""}' is built up with +; use stringbuilder() (sbappend, then sbtostring)`,
    start: site.start,
    end: site.end,
    data: { target: site.target ?? "", start: String(site.start), end: String(site.end) },
  }));
}

export function complexityRule(ctx: ScriptContext): Diagnostic[] {
  const metrics = calculateComplexity(ctx.program, ctx.source);
  const result: Diagnostic[] = [];
  const firstEnd = Math.min(ctx.source.length, Math.max(1, ctx.source.indexOf("\n")));
  if (metrics.cyclomaticComplexity > MAX_CYCLOMATIC_COMPLEXITY) {
    result.push({
      code: "high-complexity",
      severity: "warning",
      message: `High cyclomatic complexity (${metrics.cyclomaticComplexity}; recommended ≤ ${MAX_CYCLOMATIC_COMPLEXITY}). Consider extracting helper util/commerce libraries.`,
      start: 0,
      end: firstEnd,
    });
  }
  if (metrics.maxNestingDepth > MAX_NESTING_DEPTH) {
    result.push({
      code: "deep-nesting",
      severity: "hint",
      message: `Deep block nesting (depth ${metrics.maxNestingDepth}; recommended ≤ ${MAX_NESTING_DEPTH}).`,
      start: 0,
      end: firstEnd,
    });
  }
  if (metrics.lineCount > MAX_LINE_COUNT) {
    result.push({
      code: "large-script",
      severity: "hint",
      message: `Large script (${metrics.lineCount} lines; recommended ≤ ${MAX_LINE_COUNT}).`,
      start: 0,
      end: firstEnd,
    });
  }
  for (const span of metrics.bmqlInLoopOffsets) {
    result.push({
      code: "bmql-in-loop",
      severity: "warning",
      message: "bmql() called inside a loop (N+1 query risk); consider querying once before the loop and indexing into a dict.",
      start: span.start,
      end: span.end,
    });
  }
  return result;
}
