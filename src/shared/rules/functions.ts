import { directCalls } from "../analysis.ts";
import type { Diagnostic } from "../diagnostics.ts";
import type { ScriptContext } from "../script-context.ts";

function plural(count: number): string {
  return `${count} argument${count === 1 ? "" : "s"}`;
}

function expected(min: number, max: number): string {
  if (max === Infinity) return `at least ${plural(min)}`;
  return min === max ? plural(min) : `${min} to ${max} arguments`;
}

/** Calls to built-in functions: existence, argument count, deprecation. */
export function functionRule(ctx: ScriptContext): Diagnostic[] {
  const result: Diagnostic[] = [];
  for (const call of directCalls(ctx.program)) {
    const fn = ctx.catalog.lookup(call.name);
    if (fn === undefined) {
      result.push({ code: "unknown-function", severity: "warning", message: `Unknown function '${call.name}'`, start: call.nameStart, end: call.nameEnd });
      continue;
    }
    if (fn.arityKnown && (call.argCount < fn.minArgs || call.argCount > fn.maxArgs)) {
      result.push({
        code: "wrong-arg-count",
        severity: "error",
        message: `${fn.name} expects ${expected(fn.minArgs, fn.maxArgs)} but got ${call.argCount}`,
        start: call.start,
        end: call.end,
      });
    }
    if (fn.deprecated && ctx.options.standards.deprecatedFunction) {
      result.push({ code: "deprecated-function", severity: "warning", message: `'${fn.name}' is deprecated`, start: call.nameStart, end: call.nameEnd, tag: "deprecated" });
    }
  }
  return result;
}
