// Hover and suggestions for the attributes of configuration.

import { counted } from "../counted.ts";
import { withVariableName } from "../cpq-names.ts";
import { bmlTypeOf } from "../config-attributes.ts";
import type { UsableAttribute } from "../config-attributes.ts";
import type { ScriptContext } from "../script-context.ts";
import type { CompletionEntry } from "./completion.ts";
import { codeBlock, escapeMarkdown } from "./markdown.ts";

const typeText = ({ attribute }: UsableAttribute): string => `${attribute.type || "attribute"}${attribute.isArray ? "[]" : ""}`;
const placeText = ({ level, product }: UsableAttribute): string => (product.path.length === 0 ? level : `${level}: ${withVariableName(product.label, product.path[product.path.length - 1])}`);

export function configAttributeMarkdown(entry: UsableAttribute): string {
  const { attribute, product, uses } = entry;
  const setLabel = attribute.arraySet === null ? "" : (product.arraySets.find((s) => s.variableName === attribute.arraySet)?.label ?? attribute.arraySet);
  const bmlType = bmlTypeOf(attribute);
  const lines = [
    attribute.label === "" ? "" : `**Label**: ${escapeMarkdown(attribute.label)}`,
    `**Belongs to**: ${escapeMarkdown(placeText(entry))}`,
    setLabel === "" ? "" : `**Array set**: ${escapeMarkdown(setLabel)}`,
    attribute.displayType === "" ? "" : `**Shown as**: ${escapeMarkdown(attribute.displayType)}`,
    bmlType === null ? "" : `**Type in BML**: ${bmlType}`,
    `**Required**: ${attribute.required ? "Yes" : "No"}`,
    attribute.status === "" || attribute.status === "Active" ? "" : `**Status**: ${escapeMarkdown(attribute.status)}`,
    uses === undefined ? "" : `**Used in**: ${counted(uses, "configuration script")}`,
  ].filter((line) => line !== "");
  return [codeBlock("bml", `(configuration attribute) ${attribute.variableName}: ${typeText(entry)}`), lines.map((line) => `- ${line}`).join("\n"), escapeMarkdown(attribute.description)].filter((text) => text !== "").join("\n\n");
}

/** Every attribute the script can use, the most used first. */
export function configAttributeCompletions(ctx: ScriptContext, existingNames: ReadonlySet<string>): CompletionEntry[] {
  const seen = new Set(existingNames);
  return (ctx.index.configAttributes(ctx.path)?.attributes ?? []).flatMap((entry, position) => {
    const { attribute } = entry;
    // Two families can have an attribute of the same name; a rule for all products sees both.
    if (seen.has(attribute.variableName)) return [];
    seen.add(attribute.variableName);
    const label = attribute.label === "" ? "" : ` — ${attribute.label}`;
    return [{ label: attribute.variableName, kind: "variable" as const, detail: `${placeText(entry)} (${typeText(entry)})${label}`, documentation: configAttributeMarkdown(entry), sortText: `1${String(position).padStart(5, "0")}` }];
  });
}
