// Pure view-model helpers for the Explorer Commerce Attributes group.

import { splitAttributes } from "./attribute-lists.ts";
import { parseProcessAttributesJson } from "./attributes.ts";
import type { ParsedAttribute, ProcessAttributesFile } from "./attributes.ts";
import type { SystemAttribute } from "./system-attributes.ts";

export type AttributeSortMode = "name" | "dateModified";

export type AttributeMetadataStatus =
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "ok"; file: ProcessAttributesFile };

export interface UsageTypeGroup {
  usageType: string;
  attributes: ParsedAttribute[];
}

export interface TypeGroup {
  type: string;
  attributes: ParsedAttribute[];
}

/** What the tree shows for a process: Header and Line attributes under their BML names, without the system ones. */
export function explorerAttributes(file: ProcessAttributesFile, system: readonly SystemAttribute[] | null): { header: ParsedAttribute[]; line: ParsedAttribute[] } {
  const split = splitAttributes(file, system);
  return { header: split.header.map((a) => a.attribute), line: split.line.map((a) => a.attribute) };
}

const OTHER_LABEL = "Other";

/** Classify on-disk attributes.json text: valid file, corrupt/unreadable, or absent. */
export function attributeMetadataStatus(text: string | null): AttributeMetadataStatus {
  if (text === null) return { status: "missing" };
  const file = parseProcessAttributesJson(text);
  return file === null ? { status: "invalid" } : { status: "ok", file };
}

function normalizeBucket(value: string | null): string {
  if (value === null) return OTHER_LABEL;
  const trimmed = value.trim();
  return trimmed === "" ? OTHER_LABEL : trimmed;
}

function usageTypeRank(name: string): number {
  const lower = name.toLowerCase();
  if (lower === "system") return 0;
  if (lower === "general") return 1;
  if (name === OTHER_LABEL) return 3;
  return 2;
}

/** Group attributes by usageType: System, General, others A-Z, then Other for missing. */
export function usageTypeGroups(attributes: readonly ParsedAttribute[]): UsageTypeGroup[] {
  const buckets = new Map<string, ParsedAttribute[]>();
  for (const attr of attributes) {
    const key = normalizeBucket(attr.usageType);
    const list = buckets.get(key);
    if (list !== undefined) list.push(attr);
    else buckets.set(key, [attr]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => usageTypeRank(a) - usageTypeRank(b) || a.localeCompare(b))
    .map(([usageType, list]) => ({ usageType, attributes: list }));
}

function parseModifiedMs(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function compareAttributes(a: ParsedAttribute, b: ParsedAttribute, sortMode: AttributeSortMode): number {
  if (sortMode === "dateModified") {
    const msA = parseModifiedMs(a.dateModified);
    const msB = parseModifiedMs(b.dateModified);
    if (msA !== null && msB !== null && msA !== msB) return msB - msA;
    if (msA !== null && msB === null) return -1;
    if (msA === null && msB !== null) return 1;
  }
  return a.variableName.localeCompare(b.variableName);
}

/** Group attributes by type (A-Z, Other last) and sort leaves by name or dateModified. */
export function typeGroups(attributes: readonly ParsedAttribute[], sortMode: AttributeSortMode): TypeGroup[] {
  const buckets = new Map<string, ParsedAttribute[]>();
  for (const attr of attributes) {
    const key = normalizeBucket(attr.type);
    const list = buckets.get(key);
    if (list !== undefined) list.push(attr);
    else buckets.set(key, [attr]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => {
      if (a === OTHER_LABEL && b !== OTHER_LABEL) return 1;
      if (b === OTHER_LABEL && a !== OTHER_LABEL) return -1;
      return a.localeCompare(b);
    })
    .map(([type, list]) => ({
      type,
      attributes: [...list].sort((a, b) => compareAttributes(a, b, sortMode)),
    }));
}

export function isMenuAttribute(attr: ParsedAttribute): boolean {
  if (attr.menuItems !== undefined && attr.menuItems.length > 0) return true;
  return (attr.type ?? "").trim().toLowerCase() === "menu";
}

export function formatAttributeTooltip(attr: ParsedAttribute): string {
  const lines = [attr.label !== "" ? `${attr.variableName} — ${attr.label}` : attr.variableName];
  if (attr.description !== "") lines.push(attr.description);
  if (attr.type !== null) lines.push(`Type: ${attr.type}`);
  if (attr.usageType !== null) lines.push(`Usage: ${attr.usageType}`);
  if (attr.userDefault !== null && attr.userDefault !== "") lines.push(`Default: ${attr.userDefault}`);
  if (attr.dateModified !== null && attr.dateModified !== "") lines.push(`Modified: ${attr.dateModified}`);
  return lines.join("\n");
}
