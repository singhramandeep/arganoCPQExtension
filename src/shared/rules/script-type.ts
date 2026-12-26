// What a script of a rule must return, by its Script type. Only in the Open Workspace, and only where the type is certain.

import { walk } from "../analysis.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { expressionTypes } from "../return-type.ts";
import type { ScriptContext } from "../script-context.ts";
import { expectedReturnOf } from "../script-types.ts";
import type { ExpectedReturn } from "../script-types.ts";

const EXPECTED: Readonly<Record<ExpectedReturn, string>> = {
  boolean: "a Boolean",
  constraints: "a Dictionary of String Dictionaries, with the BM_CM_RULES_* keys inside",
};

export function scriptTypeReturnRule(ctx: ScriptContext): Diagnostic[] {
  const scriptType = ctx.index.scriptTypeOf(ctx.path);
  const expected = scriptType === null ? null : expectedReturnOf(scriptType);
  if (scriptType === null || expected === null) return [];
  const rule = `A script of the type ${scriptType.type} must return ${EXPECTED[expected]}`;
  const typeOf = expressionTypes(ctx.program, ctx.parameters ?? []);
  const found: Diagnostic[] = [];
  let returnsValue = false;
  walk(ctx.program, (node) => {
    if (node.kind !== "Return" || node.value === null) return;
    returnsValue = true;
    // No certain type is ever a Dictionary of Dictionaries, so for constraints every certain type is a wrong one.
    const type = typeOf(node.value);
    if (type === null || (expected === "boolean" && type === "Boolean")) return;
    found.push({ code: "script-type-return", severity: "warning", message: `${rule}, but this returns ${type}`, start: node.value.start, end: node.value.end });
  });
  if (!returnsValue) found.push({ code: "script-type-return", severity: "warning", message: `${rule}, but it never returns a value`, start: 0, end: Math.min(1, ctx.source.length) });
  return found;
}
