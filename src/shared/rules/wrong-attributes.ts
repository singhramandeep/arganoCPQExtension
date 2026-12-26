import { assignedNames, readIdentifiers, variableSpansInText, walk } from "../analysis.ts";
import { areNamesChecked } from "../open-workspace.ts";
import type { AttributeListName } from "../attribute-lists.ts";
import { WRONG_MARK } from "../attribute-notes.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { attributeListOf, returnStringWrites } from "../return-strings.ts";
import type { ScriptContext } from "../script-context.ts";

/** Every use of an attribute that the user marked as wrong in the Attributes panel. */
export function wrongAttributeRule(ctx: ScriptContext): Diagnostic[] {
  if (!areNamesChecked(ctx.path, ctx.kind)) return [];
  const wrong = ctx.index.commerceAttributes(ctx.path).filter((e) => e.wrong && (ctx.kind === "commerce" || e.scope === "systemAttributes"));
  if (wrong.length === 0) return [];
  const diagnostics: Diagnostic[] = [];
  const check = (name: string, list: AttributeListName, at: { start: number; end: number }, isReturnString = false): void => {
    const nameOf = (e: (typeof wrong)[number]): string => (isReturnString ? (e.dataName ?? e.attribute.variableName) : e.attribute.variableName);
    if (!wrong.some((e) => nameOf(e) === name && (e.scope === list || e.scope === "systemAttributes"))) return;
    diagnostics.push({ code: "wrong-attribute", severity: "warning", message: `'${name}': ${WRONG_MARK}`, start: at.start, end: at.end, data: { name } });
  };
  const local = assignedNames(ctx.program);
  const parameters = new Set(ctx.parameterNames ?? []);
  for (const id of readIdentifiers(ctx.program)) if (!local.has(id.name) && !parameters.has(id.name)) check(id.name, "mainDocAttributes", id);
  walk(ctx.program, (node) => {
    if (node.kind !== "String") return;
    // A query reads a variable as `$name`.
    for (const { name, start, end } of variableSpansInText(ctx.source.slice(node.start, node.end))) {
      if (!local.has(name) && !parameters.has(name)) check(name, "mainDocAttributes", { start: node.start + start, end: node.start + end });
    }
  });
  if (ctx.kind !== "commerce") return diagnostics;
  walk(ctx.program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      if (!parameters.has(node.target.name)) check(node.target.name, "mainDocAttributes", node.target);
    } else if (node.kind === "Member" && node.object.kind === "Identifier" && node.object.name !== "util" && node.object.name !== "commerce") check(node.property.name, "subDocAttributes", node.property);
  });
  for (const write of returnStringWrites(ctx.program)) check(write.name, attributeListOf(write.scope), write, true);
  return diagnostics;
}
