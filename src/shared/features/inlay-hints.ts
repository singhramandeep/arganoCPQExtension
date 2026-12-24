// Inlay hints: parameter names shown before call arguments, for util/commerce library calls and built-ins with one signature.

import { walk } from "../analysis.ts";
import type { CallExpression, Expression } from "../ast.ts";
import { parameterName } from "../catalog.ts";
import type { ScriptContext } from "../script-context.ts";
import { libraryPrefix } from "../symbols.ts";

export interface InlayHint {
  offset: number;
  label: string;
}

/** Parameter names for the call, or null when they cannot be known for certain. */
function parameterNamesOf(ctx: ScriptContext, call: CallExpression): string[] | null {
  const callee = call.callee;
  if (callee.kind === "Member" && callee.object.kind === "Identifier") {
    const kind = libraryPrefix(callee.object.name);
    if (kind === null) return null;
    const target = ctx.index.resolve(ctx.path, kind, callee.property.name);
    return target?.meta?.parameters.map((p) => p.name) ?? null;
  }
  if (callee.kind === "Identifier") {
    const fn = ctx.catalog.lookup(callee.name);
    // Several signatures mean several parameter lists; the hint would be a guess.
    if (fn === undefined || fn.signatures.length !== 1) return null;
    return fn.signatures[0].parameters.map(parameterName);
  }
  return null;
}

/** A hint repeats what the code already says when the argument is a variable with the parameter's name. */
function repeatsParameter(arg: Expression, name: string): boolean {
  return arg.kind === "Identifier" && arg.name === name;
}

function hintsForCall(ctx: ScriptContext, call: CallExpression): InlayHint[] {
  const names = parameterNamesOf(ctx, call);
  if (names === null) return [];
  const hints: InlayHint[] = [];
  call.args.forEach((arg, index) => {
    const name = names[index];
    if (name === undefined || name === "" || repeatsParameter(arg, name)) return;
    hints.push({ offset: arg.start, label: `${name}:` });
  });
  return hints;
}

/** Hints whose position lies in `[start, end]`, in source order. */
export function inlayHintsIn(ctx: ScriptContext, start: number, end: number): InlayHint[] {
  const hints: InlayHint[] = [];
  walk(ctx.program, (node) => {
    if (node.kind !== "Call" || node.end < start || node.start > end) return;
    hints.push(...hintsForCall(ctx, node));
  });
  return hints.filter((hint) => hint.offset >= start && hint.offset <= end).sort((a, b) => a.offset - b.offset);
}
