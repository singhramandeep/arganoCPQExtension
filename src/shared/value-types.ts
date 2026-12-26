// The type of each value in a script, with the types of the configuration attributes that the script can use.

import type { Expression } from "./ast.ts";
import { bmlTypesOf } from "./config-attributes.ts";
import { expressionTypes } from "./return-type.ts";
import type { ScriptContext } from "./script-context.ts";

export function configTypesOf(ctx: ScriptContext): ReadonlyMap<string, string> {
  const usable = ctx.index.configAttributes(ctx.path);
  return usable === null ? new Map() : bmlTypesOf(usable);
}

/** Null for a value whose type is not certain. */
export function expressionTypesIn(ctx: ScriptContext): (node: Expression) => string | null {
  return expressionTypes(ctx.program, ctx.parameters ?? [], configTypesOf(ctx));
}
