// The environment's System attributes, from GET /commerceProcessSetups/systemAttributes, saved as metadata/system-attributes.json.
// This list alone decides what is a System attribute (ADR 0010); `usageType` in attributes.json does not.

import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import type { ParsedAttribute } from "./attributes.ts";

export const SYSTEM_ATTRIBUTES_JSON = "system-attributes.json";
export const SYSTEM_ATTRIBUTES_MD = "system-attributes.md";

export interface SystemAttribute {
  variableName: string;
  label: string;
  description: string;
  type: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parseSystemAttribute(raw: unknown): SystemAttribute | null {
  if (!isRecord(raw) || text(raw.variableName).trim() === "") return null;
  const type = isRecord(raw.type) ? text(raw.type.displayValue) : text(raw.type);
  return { variableName: text(raw.variableName).trim(), label: text(raw.label), description: text(raw.description), type: type === "" ? null : type };
}

/** Valid entries, first one wins for a repeated name, A-Z. Line-only attributes are never System, even if the server lists them. */
export function parseSystemAttributes(items: readonly unknown[]): SystemAttribute[] {
  const byName = new Map<string, SystemAttribute>();
  for (const item of items) {
    const parsed = parseSystemAttribute(item);
    if (parsed !== null && !byName.has(parsed.variableName) && !LINE_ONLY_ATTRIBUTES.has(parsed.variableName)) byName.set(parsed.variableName, parsed);
  }
  return [...byName.values()].sort((a, b) => a.variableName.localeCompare(b.variableName));
}

/** Oracle documents the fields but not the wrapper, so a plain array and the usual `items` page are both accepted. Null for anything else. */
export function systemAttributesPage(body: unknown): { items: unknown[]; hasMore: boolean } | null {
  if (Array.isArray(body)) return { items: body, hasMore: false };
  if (isRecord(body) && Array.isArray(body.items)) return { items: body.items, hasMore: body.hasMore === true };
  return null;
}

export function serializeSystemAttributes(attributes: readonly SystemAttribute[]): string {
  return `${JSON.stringify({ systemAttributes: attributes }, null, 2)}\n`;
}

/** Reads a saved system-attributes.json. Null when it is missing, broken or empty, so callers treat it as not fetched. */
export function parseSystemAttributesJson(json: string | null): SystemAttribute[] | null {
  if (json === null) return null;
  try {
    const raw = JSON.parse(json) as unknown;
    if (!isRecord(raw) || !Array.isArray(raw.systemAttributes)) return null;
    const attributes = parseSystemAttributes(raw.systemAttributes);
    return attributes.length === 0 ? null : attributes;
  } catch {
    return null;
  }
}

export function systemAsParsedAttribute(attribute: SystemAttribute): ParsedAttribute {
  return { ...attribute, userDefault: null, usageType: "System", dateModified: null };
}
