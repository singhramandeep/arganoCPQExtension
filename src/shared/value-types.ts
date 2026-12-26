// The type of each value in a script, with the types of the configuration attributes that the script can use.

import { walk } from "./analysis.ts";
import type { AssignStatement, Expression } from "./ast.ts";
import { bmlTypesOf } from "./config-attributes.ts";
import { expressionTypes } from "./return-type.ts";
import type { ScriptContext } from "./script-context.ts";

function configTypesOf(ctx: ScriptContext): ReadonlyMap<string, string> {
  const usable = ctx.index.configAttributes(ctx.path);
  return usable === null ? new Map() : bmlTypesOf(usable);
}

/** Null for a value whose type is not certain. */
export function expressionTypesIn(ctx: ScriptContext): (node: Expression) => string | null {
  return expressionTypes(ctx.program, ctx.parameters ?? [], configTypesOf(ctx));
}

export interface AttributeAssignment {
  statement: AssignStatement;
  name: string;
  /** Of the attribute, spelled as in BML. */
  type: string;
}

/** Every place where the script gives a value to a configuration attribute or to one row of it. */
export function attributeAssignments(ctx: ScriptContext): AttributeAssignment[] {
  const types = configTypesOf(ctx);
  const found: AttributeAssignment[] = [];
  if (types.size === 0) return found;
  const parameters = new Set((ctx.parameters ?? []).map((p) => p.name));
  walk(ctx.program, (node) => {
    if (node.kind !== "Assign") return;
    const target = node.target.kind === "Index" ? node.target.object : node.target;
    const type = target.kind === "Identifier" && !parameters.has(target.name) ? types.get(target.name) : undefined;
    if (target.kind === "Identifier" && type !== undefined) found.push({ statement: node, name: target.name, type });
  });
  return found;
}
