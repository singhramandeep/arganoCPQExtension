// Markdown for commerce attributes from attributes.json (hover and completion share it).

import { setupStepTitle } from "../environment-setup.ts";
import type { CommerceAttributeEntry } from "../workspace-index.ts";
import { scriptLinks } from "./links.ts";
import { codeBlock, escapeMarkdown, inlineCode } from "./markdown.ts";

/** Extra context the hover has and completion does not. */
export interface AttributeHoverInfo {
  users?: readonly string[];
  /** The same variable name also exists in the other scope (header vs line). */
  alsoInOtherScope?: boolean;
  /** Script to offer an "add to -meta.json" link for when the attribute is not declared. */
  scriptPath?: string;
}

const SCOPE_LABELS = { mainDocAttributes: "header attribute", subDocAttributes: "line attribute", systemAttributes: "system attribute" } as const;

function detailLines(entry: CommerceAttributeEntry): string | null {
  const { attribute, dataName } = entry;
  const lines: string[] = [];
  if (dataName !== undefined) lines.push(`- **Name in attributes.json**: ${inlineCode(dataName)}`);
  if (attribute.label !== "") lines.push(`- **Label**: ${escapeMarkdown(attribute.label)}`);
  if (attribute.usageType !== null && attribute.usageType !== "") lines.push(`- **Usage**: ${escapeMarkdown(attribute.usageType)}`);
  if (attribute.userDefault !== null && attribute.userDefault !== "") lines.push(`- **Default**: ${inlineCode(attribute.userDefault)}`);
  return lines.length > 0 ? lines.join("\n") : null;
}

function declarationLine(entry: CommerceAttributeEntry, declaredInMeta: boolean, scriptPath: string | undefined): string {
  if (declaredInMeta) return `*Declared in \`${entry.scope}\`*`;
  if (entry.unclassified) return `*Its \`-meta.json\` list is not known yet: run* **${setupStepTitle("fetchSystemAttributes")}** *in* **BML: Manage Customer Environments**.`;
  if (scriptPath === undefined) return "*Not yet declared in `-meta.json`*";
  const args = encodeURIComponent(JSON.stringify([scriptPath, entry.attribute.variableName, entry.scope]));
  return `*Not yet declared in \`-meta.json\`*: [Add to ${entry.scope}](command:argano.bml.addAttributeToMeta?${args})`;
}

export function attributeMarkdown(entry: CommerceAttributeEntry, declaredInMeta?: boolean, info: AttributeHoverInfo = {}): string {
  const { attribute, scope } = entry;
  const label = SCOPE_LABELS[scope];
  const parts = [codeBlock("bml", `(${label}) ${attribute.variableName}: ${attribute.type ?? "unknown"}`)];
  parts.push(`**${label[0].toUpperCase()}${label.slice(1)}** · process ${inlineCode(entry.processVarName)}`);
  const details = detailLines(entry);
  if (details !== null) parts.push(details);
  if (attribute.description !== "") parts.push(escapeMarkdown(attribute.description));
  if (declaredInMeta !== undefined) parts.push(declarationLine(entry, declaredInMeta, info.scriptPath));
  if (info.alsoInOtherScope === true) parts.push(`*Also a ${scope === "mainDocAttributes" ? "line" : "header"} attribute with the same name; this hover shows the ${label}.*`);
  if (info.users !== undefined && info.users.length > 0) parts.push(`Used by ${info.users.length} script${info.users.length === 1 ? "" : "s"}: ${scriptLinks(info.users)}`);
  return parts.join("\n\n");
}
