// Pure parser for Oracle CPQ commerce attribute metadata (/rest/v19/commerceProcesses/.../attributes).

import type { AttributeListName } from "./attribute-lists.ts";
import { escapeRegExp } from "./regex.ts";

/** Read only as `line.<name>` and listed only in `subDocAttributes`, whatever level or usage type CPQ reports for them. */
export const LINE_ONLY_ATTRIBUTES: ReadonlySet<string> = new Set(["_document_number", "_parent_doc_number"]);

export interface ParsedMenuItem {
  displayText: string;
  value: string;
}

export interface ParsedAttribute {
  /** The primary key in CPQ. Missing in files that a version before 0.1.128 saved, and when CPQ does not send it. */
  id?: number;
  label: string;
  description: string;
  userDefault: string | null;
  variableName: string;
  type: string | null;
  usageType: string | null;
  dateModified: string | null;
  /** Missing in files that an older version saved, and when CPQ does not send it. */
  required?: boolean;
  menuItems?: ParsedMenuItem[];
}

export interface ProcessAttributesFile {
  processVarName: string;
  transactionVarName: string;
  transactionLineVarName: string;
  transaction: ParsedAttribute[];
  transactionLine: ParsedAttribute[];
  /** Saved by a version that keeps the IDs. It says nothing about whether CPQ sent them. */
  hasIds?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function displayValueOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.displayValue === "string") return value.displayValue;
  return null;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function parseMenuItem(raw: unknown): ParsedMenuItem | null {
  if (!isRecord(raw)) return null;
  const displayText = typeof raw.displayText === "string"
    ? raw.displayText
    : typeof raw.label === "string"
      ? raw.label
      : null;
  const value = typeof raw.value === "string"
    ? raw.value
    : typeof raw.variableName === "string"
      ? raw.variableName
      : null;
  if (displayText === null && value === null) return null;
  return {
    displayText: displayText ?? value ?? "",
    value: value ?? displayText ?? "",
  };
}

/** Extracts the curated fields from a raw CPQ attribute object. */
export function parseAttributeItem(raw: unknown): ParsedAttribute | null {
  if (!isRecord(raw) || typeof raw.variableName !== "string" || raw.variableName.trim() === "") return null;
  const item: ParsedAttribute = {
    label: typeof raw.label === "string" ? raw.label : "",
    description: typeof raw.description === "string" ? raw.description : "",
    userDefault: optionalString(raw.userDefault),
    variableName: raw.variableName,
    type: displayValueOf(raw.type),
    usageType: displayValueOf(raw.usageType),
    dateModified: optionalString(raw.dateModified),
  };
  if (typeof raw.id === "number" && Number.isInteger(raw.id)) item.id = raw.id;
  if (typeof raw.required === "boolean") item.required = raw.required;
  if (Array.isArray(raw.menuItems)) {
    item.menuItems = raw.menuItems
      .map(parseMenuItem)
      .filter((m): m is ParsedMenuItem => m !== null);
  }
  return item;
}

export function parseProcessAttributesJson(text: string): ProcessAttributesFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !isRecord(raw) ||
    typeof raw.processVarName !== "string" ||
    typeof raw.transactionVarName !== "string" ||
    typeof raw.transactionLineVarName !== "string" ||
    !Array.isArray(raw.transaction) ||
    !Array.isArray(raw.transactionLine)
  ) {
    return null;
  }
  const file = buildProcessAttributes(
    raw.processVarName,
    raw.transactionVarName,
    raw.transactionLineVarName,
    raw.transaction,
    raw.transactionLine,
  );
  return raw.hasIds === true ? { ...file, hasIds: true } : file;
}

/**
 * Zero-based line of an attribute in the text of a saved attributes.json, or null when it is not there. A header and a line
 * attribute can share a name, so only the part of the file for that document is searched.
 */
export function savedAttributeLine(text: string, name: string, scope: AttributeListName): number | null {
  const lineStart = /"transactionLine"\s*:\s*\[/.exec(text)?.index ?? text.length;
  const from = scope === "subDocAttributes" ? lineStart : 0;
  const to = scope === "mainDocAttributes" ? lineStart : text.length;
  const found = new RegExp(`"variableName"\\s*:\\s*${escapeRegExp(JSON.stringify(name))}`).exec(text.slice(from, to));
  return found === null ? null : text.slice(0, from + found.index).split("\n").length - 1;
}

export function buildProcessAttributes(
  processVarName: string,
  transactionVarName: string,
  transactionLineVarName: string,
  rawTransaction: readonly unknown[],
  rawTransactionLine: readonly unknown[],
): ProcessAttributesFile {
  return {
    processVarName,
    transactionVarName,
    transactionLineVarName,
    transaction: rawTransaction.map(parseAttributeItem).filter((a): a is ParsedAttribute => a !== null),
    transactionLine: rawTransactionLine.map(parseAttributeItem).filter((a): a is ParsedAttribute => a !== null),
  };
}
