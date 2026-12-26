// Diagnostic rule: a value of the wrong type goes into a configuration attribute. Only where both types are certain.

import type { Diagnostic } from "../diagnostics.ts";
import { attributeAssignments, expressionTypesIn } from "../value-types.ts";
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
