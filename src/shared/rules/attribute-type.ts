// Diagnostic rule: a value of the wrong type goes into a configuration attribute. Only where both types are certain.

import { walk } from "../analysis.ts";
import type { AssignStatement } from "../ast.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { configTypesOf, expressionTypesIn } from "../value-types.ts";
import type { ScriptContext } from "../script-context.ts";

const elementOf = (type: string): string => type.replace(/(\[\])+$/, "");

/** How to turn a value into the type of the attribute; empty when there is no single right way. */
const CONVERSIONS: Readonly<Record<string, string>> = {
  "Integer>String": "use string(value)",
  "Float>String": "use string(value)",
  "Boolean>String": "use string(value)",
  "String>Integer": "use atoi(value)",
  "String>Float": "use atof(value)",
  "Float>Integer": "use integer(round(value, 0))",
};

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

export function attributeTypeRule(ctx: ScriptContext): Diagnostic[] {
  const typeOf = expressionTypesIn(ctx);
  return attributeAssignments(ctx).flatMap(({ statement: { value }, name, type }) => {
    const given = typeOf(value);
    if (given === null) return [];
    // One value or a whole array: which of them fits depends on the rule, so only the type of a value is compared.
    const [wanted, actual] = [elementOf(type), elementOf(given)];
    if (wanted === actual || (wanted === "Float" && actual === "Integer")) return [];
    const conversion = given === actual ? CONVERSIONS[`${actual}>${wanted}`] : undefined;
    const message = `'${name}' is a configuration attribute of type ${type}, but this value is ${given}${conversion === undefined ? "" : `; ${conversion}`}`;
    return [{ code: "attribute-type", severity: "warning" as const, message, start: value.start, end: value.end }];
  });
}
