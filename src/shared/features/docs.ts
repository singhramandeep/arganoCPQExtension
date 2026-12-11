// Markdown documentation for built-in functions and library scripts (hover and completion share it).

import type { CatalogFunction } from "../catalog.ts";
import type { CommerceAttributeEntry, ScriptEntry } from "../workspace-index.ts";
import type { ParsedDataTable, ParsedDataTableColumn } from "../data-tables.ts";

const MAX_EXAMPLE_LENGTH = 700;

function code(text: string): string {
  return `\`\`\`bml\n${text}\n\`\`\``;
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
  const example = fn.entry.examples.find((e) => e.length <= MAX_EXAMPLE_LENGTH);
  if (example !== undefined) parts.push(`**Example**\n\n${code(example)}`);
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
    if (meta.description !== "") parts.push(meta.description);
    if (meta.name !== meta.variableName) parts.push(`*Display name: ${meta.name}*`);
  }
  return parts.join("\n\n");
}

export function attributeMarkdown(entry: CommerceAttributeEntry, declaredInMeta?: boolean): string {
  const { attribute, scope } = entry;
  const scopeLabel = scope === "mainDocAttributes" ? "header attribute" : "line attribute";
  const typeText = attribute.type ?? "unknown";
  const parts = [code(`(${scopeLabel}) ${attribute.variableName}: ${typeText}`)];
  const metaLines: string[] = [];
  if (attribute.label !== "") metaLines.push(`- **Label**: ${attribute.label}`);
  if (attribute.usageType !== null && attribute.usageType !== "") metaLines.push(`- **Usage**: ${attribute.usageType}`);
  if (attribute.userDefault !== null && attribute.userDefault !== "") metaLines.push(`- **Default**: \`${attribute.userDefault}\``);
  if (metaLines.length > 0) parts.push(metaLines.join("\n"));
  if (attribute.description !== "") parts.push(attribute.description);
  if (declaredInMeta !== undefined) {
    parts.push(declaredInMeta ? `*Declared in \`${scope}\`*` : "*Not yet declared in `-meta.json`*");
  }
  return parts.join("\n\n");
}

export function dataTableMarkdown(table: ParsedDataTable): string {
  const parts = [code(`(data table) ${table.name}`)];
  const state = table.isLive ? "Live" : "Standard";
  const deployState = table.hasUndeployedChanges === true ? " (Has undeployed changes)" : table.hasUndeployedChanges === false ? " (Deployed)" : "";
  const metaLines: string[] = [
    `- **State**: ${state}${deployState}`,
    `- **Columns**: ${table.columns.length}`,
  ];
  if (table.deployedDate) metaLines.push(`- **Deployed**: ${table.deployedDate}`);
  if (table.dateModified) metaLines.push(`- **Last Modified**: ${table.dateModified}`);
  if (table.folder !== null && table.folder !== "") metaLines.push(`- **Folder**: \`${table.folder}\``);
  const keyCols = table.columns.filter((c) => c.key).map((c) => `\`${c.name}\``);
  if (keyCols.length > 0) metaLines.push(`- **Keys**: ${keyCols.join(", ")}`);
  parts.push(metaLines.join("\n"));
  if (table.description !== "") parts.push(table.description);
  return parts.join("\n\n");
}

export function dataTableColumnMarkdown(tableName: string, column: ParsedDataTableColumn): string {
  const typeText = column.type !== "" ? column.type : "unknown";
  const parts = [code(`(column) ${tableName}.${column.name}: ${typeText}`)];
  parts.push(`- **Key**: ${column.key ? "Yes" : "No"}\n- **Indexed**: ${column.index ? "Yes" : "No"}`);
  if (column.description !== "") parts.push(column.description);
  return parts.join("\n\n");
}
