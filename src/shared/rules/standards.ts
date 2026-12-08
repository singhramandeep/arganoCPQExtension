import { walk } from "../analysis.ts";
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
  const result: Diagnostic[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "Print") result.push({ code: "print-statement", severity: "hint", message: "print is meant for debugging; remove it before publishing", start: node.start, end: node.end });
  });
  return result;
}
