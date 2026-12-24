// Markdown documentation for built-in functions and library scripts (hover and completion share it).

import type { CatalogFunction } from "../catalog.ts";
import { functionKey } from "../function-library.ts";
import type { ScriptEntry } from "../workspace-index.ts";
import { codeBlock, escapeMarkdown } from "./markdown.ts";

const MAX_EXAMPLE_LENGTH = 700;
const MAX_EXAMPLES = 3;
const MAX_EXAMPLES_LENGTH = 1400;
const MAX_RULES = 5;

/** Opens the page of one built-in function (registered by the client). */
export const OPEN_FUNCTION_DOC_COMMAND = "argano.bml.openFunctionDoc";

function code(text: string): string {
  return codeBlock("bml", text);
}

/** The first examples that fit in a tooltip. */
function shortExamples(examples: readonly string[]): string[] {
  const chosen: string[] = [];
  let length = 0;
  for (const example of examples) {
    if (chosen.length === MAX_EXAMPLES) break;
    if (example.length > MAX_EXAMPLE_LENGTH || length + example.length > MAX_EXAMPLES_LENGTH) continue;
    chosen.push(example);
    length += example.length;
  }
  return chosen;
}

export function examplesMarkdown(fn: CatalogFunction): string {
  const examples = shortExamples(fn.entry.examples);
  if (examples.length === 0) return "";
  return `**${examples.length === 1 ? "Example" : "Examples"}**\n\n${examples.map(code).join("\n\n")}`;
}

/** For hovers only: the link works where the client trusts the command. */
export function openDocLink(fn: CatalogFunction): string {
  const args = encodeURIComponent(JSON.stringify([{ fn: functionKey(fn.entry) }])).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return `[Open full documentation](command:${OPEN_FUNCTION_DOC_COMMAND}?${args})`;
}

export function functionMarkdown(fn: CatalogFunction): string {
  const parts: string[] = [];
  const signatures = fn.signatures.length > 0 ? fn.signatures.map((s) => s.label) : fn.entry.syntaxes;
  if (signatures.length > 0) parts.push(code(signatures.join("\n")));
  if (fn.deprecated) parts.push("**Deprecated**");
  if (fn.description !== "") parts.push(fn.description);
  if (fn.entry.parameters.length > 0) {
    const lines = fn.entry.parameters.map((p) => `- \`${p.name}\`${p.type === "" ? "" : ` (${p.type})`}${p.description === "" ? "" : `: ${p.description}`}`);
    parts.push(`**Parameters**\n\n${lines.join("\n")}`);
  }
  if (fn.entry.returnType !== null && fn.entry.returnType !== "") parts.push(`**Returns** ${fn.entry.returnType}`);
  const { rules = [], cautions = [] } = fn.entry;
  if (rules.length > 0) parts.push(`**Rules**\n\n${rules.slice(0, MAX_RULES).map((r) => `- ${escapeMarkdown(r)}`).join("\n")}`);
  const examples = examplesMarkdown(fn);
  if (examples !== "") parts.push(examples);
  if (cautions.length > 0) parts.push(`**Check this**\n\n${cautions.map((c) => `- ${escapeMarkdown(c)}`).join("\n")}`);
  parts.push(`*Category: ${fn.category}*`);
  return parts.join("\n\n");
}

export function librarySignature(entry: ScriptEntry): string {
  const kind = entry.location.kind;
  const meta = entry.meta;
  const parameters = meta === null ? "" : meta.parameters.map((p) => `${p.name}: ${p.type}`).join(", ");
  return `${kind}.${entry.location.varName}(${parameters})${meta === null ? "" : `: ${meta.returnType}`}`;
}

export function libraryMarkdown(entry: ScriptEntry): string {
  const parts = [code(librarySignature(entry))];
  const meta = entry.meta;
  if (meta === null) {
    parts.push("*No metadata file: parameters and return type are unknown.*");
  } else {
    if (meta.description !== "") parts.push(escapeMarkdown(meta.description));
    if (meta.name !== meta.variableName) parts.push(`*Display name: ${escapeMarkdown(meta.name)}*`);
  }
  return parts.join("\n\n");
}