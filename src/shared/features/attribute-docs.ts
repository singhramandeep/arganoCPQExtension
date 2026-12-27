// Markdown for commerce attributes from attributes.json (hover and completion share it).

import { WRONG_MARK } from "../attribute-notes.ts";
import { isMenuAttribute } from "../attributes-explorer.ts";
import type { ParsedMenuItem } from "../attributes.ts";
import { setupStepTitle } from "../environment-setup.ts";
import { COMMANDS } from "../quick-fixes.ts";
import type { CommerceAttributeEntry } from "../workspace-index.ts";
import { commandLink, FETCH_ATTRIBUTE_DETAILS_COMMAND, OPEN_ATTRIBUTES_PANEL_COMMAND, OPEN_SAVED_ATTRIBUTE_COMMAND } from "./hover-commands.ts";
import type { AttributeInPanelArg, SavedAttributeArg, ScriptEnvironmentArg } from "./hover-commands.ts";
import { scriptLinks } from "./links.ts";
import { codeBlock, escapeMarkdown, inlineCode } from "./markdown.ts";

/** Extra context the hover has and completion does not. */
export interface AttributeHoverInfo {
  users?: readonly string[];
  /** The same variable name also exists in the other scope (header vs line). */
  alsoInOtherScope?: boolean;
  /** The process as the user reads it, with its CPQ name when that is known. */
  process?: string;
  /** The script with the hover, for links that add to its `-meta.json` or fetch from its environment. */
  scriptPath?: string;
  /** The `_l` attribute of a `_t` one, or the other way round. */
  match?: CommerceAttributeEntry;
  /** The attributes.json the attribute is saved in. Without it the menu options are left out. */
  attributesFile?: string;
}

const MAX_MENU_OPTIONS = 10;

const SCOPE_LABELS = { mainDocAttributes: "header attribute", subDocAttributes: "line attribute", systemAttributes: "system attribute" } as const;

function detailLines(entry: CommerceAttributeEntry, match: CommerceAttributeEntry | undefined): string | null {
  const { attribute, dataName } = entry;
  const lines: string[] = [];
  if (dataName !== undefined) lines.push(`- **Name in attributes.json**: ${inlineCode(dataName)}`);
  if (attribute.label !== "") lines.push(`- **Label**: ${escapeMarkdown(attribute.label)}`);
  if (attribute.usageType !== null && attribute.usageType !== "") lines.push(`- **Usage**: ${escapeMarkdown(attribute.usageType)}`);
  if (attribute.userDefault !== null && attribute.userDefault !== "") lines.push(`- **Default**: ${inlineCode(attribute.userDefault)}`);
  if (attribute.required === true) lines.push("- **Required**: Yes");
  if (attribute.dateModified) lines.push(`- **Last Modified**: ${escapeMarkdown(attribute.dateModified)}`);
  if (match !== undefined) lines.push(`- **Matching ${SCOPE_LABELS[match.scope]}**: ${inlineCode(match.attribute.variableName)}${match.wrong ? ` (${WRONG_MARK[0].toLowerCase()}${WRONG_MARK.slice(1)})` : ""}`);
  return lines.length > 0 ? lines.join("\n") : null;
}

function menuOption({ value, displayText }: ParsedMenuItem): string {
  const label = displayText.replace(/[\r\n]+/g, " ").trim();
  return `- ${inlineCode(value === "" ? '""' : value)}${label === "" || label === value ? "" : `: ${escapeMarkdown(label)}`}`;
}

/** The options of a menu attribute, or the link that fetches them; null when there is nothing to show. */
function menuMarkdown(entry: CommerceAttributeEntry, attributesFile: string, scriptPath: string | undefined): string | null {
  const { menuItems, variableName } = entry.attribute;
  if (menuItems === undefined) {
    // System attributes come from their own list, where a fetch never adds options.
    if (!isMenuAttribute(entry.attribute) || entry.scope === "systemAttributes" || scriptPath === undefined) return null;
    const script: ScriptEnvironmentArg = { scriptPath };
    return `**Menu options** are not fetched yet: ${commandLink("Fetch Commerce Attribute Details", FETCH_ATTRIBUTE_DETAILS_COMMAND, script)}`;
  }
  if (menuItems.length === 0) return null;
  const lines = menuItems.slice(0, MAX_MENU_OPTIONS).map(menuOption);
  if (menuItems.length > MAX_MENU_OPTIONS) {
    const saved: SavedAttributeArg = { path: attributesFile, name: entry.dataName ?? variableName, scope: entry.scope };
    lines.push(`- ${commandLink(`and ${menuItems.length - MAX_MENU_OPTIONS} more`, OPEN_SAVED_ATTRIBUTE_COMMAND, saved)}`);
  }
  return `**Menu options**\n\n${lines.join("\n")}`;
}

function declarationLine(entry: CommerceAttributeEntry, declaredInMeta: boolean, scriptPath: string | undefined): string {
  if (declaredInMeta) return `*Declared in \`${entry.scope}\`*`;
  if (entry.unclassified) return `*Its \`-meta.json\` list is not known yet: run* **${setupStepTitle("fetchSystemAttributes")}** *in* **BML: Manage Customer Environments**.`;
  if (scriptPath === undefined) return "*Not yet declared in `-meta.json`*";
  return `*Not yet declared in \`-meta.json\`*: ${commandLink(`Add to ${entry.scope}`, COMMANDS.addAttributeToMeta, scriptPath, entry.attribute.variableName, entry.scope)}`;
}

/** Near the top, because VS Code cuts off a long hover until the user scrolls. */
function panelLink({ attribute, processVarName, scope }: CommerceAttributeEntry, scriptPath: string | undefined): string {
  if (scriptPath === undefined) return "";
  const inPanel: AttributeInPanelArg = { scriptPath, processVarName, scope, name: attribute.variableName };
  return ` · ${commandLink("Show in Attributes panel", OPEN_ATTRIBUTES_PANEL_COMMAND, inPanel)}`;
}

export function attributeMarkdown(entry: CommerceAttributeEntry, declaredInMeta?: boolean, info: AttributeHoverInfo = {}): string {
  const { attribute, scope } = entry;
  const label = SCOPE_LABELS[scope];
  const parts = [codeBlock("bml", `(${label}) ${attribute.variableName}: ${attribute.type ?? "unknown"}`)];
  parts.push(`**${label[0].toUpperCase()}${label.slice(1)}** · process ${inlineCode(info.process ?? entry.processVarName)}${panelLink(entry, info.scriptPath)}`);
  if (entry.wrong) parts.push(`**${WRONG_MARK}**`);
  const details = detailLines(entry, info.match);
  if (details !== null) parts.push(details);
  const description = entry.userDescription ?? attribute.description;
  if (description !== "") parts.push(escapeMarkdown(description));
  const menu = info.attributesFile === undefined ? null : menuMarkdown(entry, info.attributesFile, info.scriptPath);
  if (menu !== null) parts.push(menu);
  if (declaredInMeta !== undefined) parts.push(declarationLine(entry, declaredInMeta, info.scriptPath));
  if (info.alsoInOtherScope === true) parts.push(`*Also a ${scope === "mainDocAttributes" ? "line" : "header"} attribute with the same name; this hover shows the ${label}.*`);
  if (info.users !== undefined && info.users.length > 0) parts.push(`Used by ${info.users.length} script${info.users.length === 1 ? "" : "s"}: ${scriptLinks(info.users)}`);
  return parts.join("\n\n");
}
