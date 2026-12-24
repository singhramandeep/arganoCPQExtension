// Which `-meta.json` list each commerce attribute belongs in, and the name BML uses for it.
//
// - System: only what the system attributes API returned (plus `_system_*` names). See ADR 0010.
// - Header: attributes.json `transaction`. BML puts the main document's variable name in front of names that start with `_`:
//   REST `_shipTo_t_company_name` is `_transaction_shipTo_t_company_name` in BML and in `mainDocAttributes`.
// - Line: attributes.json `transactionLine`, read as `line.<name>`, never prefixed.

import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import type { ParsedAttribute, ProcessAttributesFile } from "./attributes.ts";
import { systemAsParsedAttribute } from "./system-attributes.ts";
import type { SystemAttribute } from "./system-attributes.ts";

export type AttributeListName = "mainDocAttributes" | "subDocAttributes" | "systemAttributes";
export const ATTRIBUTE_LISTS: readonly AttributeListName[] = ["mainDocAttributes", "subDocAttributes", "systemAttributes"];

/** An attribute under its BML name; `dataName` is the name in attributes.json when it differs. */
export interface NamedAttribute {
  attribute: ParsedAttribute;
  dataName?: string;
  /** The system attributes are not fetched and attributes.json says "System", so its list is not known. */
  unclassified?: true;
}

export interface SplitAttributes {
  header: NamedAttribute[];
  line: NamedAttribute[];
  system: ParsedAttribute[];
}

export interface KnownCommerceAttributes {
  /** BML names of header attributes. */
  mainDoc: ReadonlySet<string>;
  subDoc: ReadonlySet<string>;
  /** Undefined until the system attributes are fetched. */
  system?: ReadonlySet<string>;
  /** attributes.json name -> BML name, for header attributes that need the main document prefix. */
  headerNames?: ReadonlyMap<string, string>;
}

type AttributesInput = Pick<ProcessAttributesFile, "transaction" | "transactionLine"> & { transactionVarName?: string };

const isSystemName = (name: string): boolean => name.startsWith("_system_");

/** The line attribute that also exists on the header, where BML calls it `_transaction_document_number`. */
const HEADER_TWIN = "_document_number";

/** The BML name of a header attribute, or null when it exists only on the line. */
export function bmlHeaderName(dataName: string, transactionVarName: string): string | null {
  if (LINE_ONLY_ATTRIBUTES.has(dataName) && dataName !== HEADER_TWIN) return null;
  return dataName.startsWith("_") && !isSystemName(dataName) ? `_${transactionVarName}${dataName}` : dataName;
}

/** Sorts an attributes.json payload into header, line and system attributes under their BML names. */
export function splitAttributes(file: AttributesInput, systemAttributes?: readonly SystemAttribute[] | null): SplitAttributes {
  const fetched = systemAttributes ?? undefined;
  const system = new Map<string, ParsedAttribute>();
  for (const a of fetched ?? []) system.set(a.variableName, systemAsParsedAttribute(a));
  const belongsToSystem = (attribute: ParsedAttribute): boolean => {
    if (system.has(attribute.variableName)) return true;
    if (!isSystemName(attribute.variableName)) return false;
    system.set(attribute.variableName, attribute);
    return true;
  };
  const unclassified = (attribute: ParsedAttribute): { unclassified?: true } =>
    fetched === undefined && !LINE_ONLY_ATTRIBUTES.has(attribute.variableName) && (attribute.usageType ?? "").trim().toLowerCase() === "system" ? { unclassified: true } : {};

  const header = file.transaction.flatMap((attribute): NamedAttribute[] => {
    const dataName = attribute.variableName;
    const name = bmlHeaderName(dataName, file.transactionVarName || "transaction");
    if (belongsToSystem(attribute) || name === null || system.has(name)) return [];
    return [{ attribute: { ...attribute, variableName: name }, ...(name === dataName ? {} : { dataName }), ...unclassified(attribute) }];
  });
  const line = file.transactionLine.filter((a) => !belongsToSystem(a)).map((attribute): NamedAttribute => ({ attribute, ...unclassified(attribute) }));
  return { header, line, system: [...system.values()] };
}

/** The environment's System attributes: the fetched list, plus any `_system_*` name only an attributes.json has. */
export function environmentSystemAttributes(system: readonly SystemAttribute[] | null, files: readonly AttributesInput[]): ParsedAttribute[] {
  const all = new Map((system ?? []).map((a) => [a.variableName, systemAsParsedAttribute(a)]));
  for (const file of files) for (const a of splitAttributes(file, system).system) if (!all.has(a.variableName)) all.set(a.variableName, a);
  return [...all.values()];
}

export function knownCommerceAttributesFrom(file: AttributesInput, systemAttributes?: readonly SystemAttribute[] | null): KnownCommerceAttributes {
  const { header, line, system } = splitAttributes(file, systemAttributes);
  const prefix = `_${file.transactionVarName || "transaction"}_`;
  const mainDoc = new Set<string>();
  const headerNames = new Map<string, string>();
  for (const { attribute, dataName, unclassified } of header) {
    if (unclassified) continue;
    mainDoc.add(attribute.variableName);
    if (dataName === undefined) continue;
    // A name that already carries the prefix is accepted as it is: it may be the BML name.
    if (dataName.startsWith(prefix)) mainDoc.add(dataName);
    else if (!LINE_ONLY_ATTRIBUTES.has(dataName)) headerNames.set(dataName, attribute.variableName);
  }
  const subDoc = new Set(line.filter((a) => !a.unclassified).map((a) => a.attribute.variableName));
  return { mainDoc, subDoc, headerNames, ...(systemAttributes ? { system: new Set(system.map((a) => a.variableName)) } : {}) };
}

/** Where an entry of `current` should be. The same name and list means it is fine, or that nothing is known about it. */
export function correctPlacement(
  name: string,
  current: AttributeListName,
  known: KnownCommerceAttributes | undefined,
  readOnLine: boolean,
): { name: string; list: AttributeListName } {
  if (LINE_ONLY_ATTRIBUTES.has(name)) return { name, list: "subDocAttributes" };
  if (isSystemName(name) || known?.system?.has(name)) return { name, list: "systemAttributes" };
  if (known === undefined) return { name, list: current };
  const inLine = known.subDoc.has(name);
  if (current === "subDocAttributes" && inLine) return { name, list: current };
  const bmlName = known.headerNames?.get(name);
  if (bmlName !== undefined) return inLine && readOnLine ? { name, list: "subDocAttributes" } : { name: bmlName, list: "mainDocAttributes" };
  const inHeader = known.mainDoc.has(name);
  if (inHeader && inLine) return { name, list: current === "systemAttributes" ? (readOnLine ? "subDocAttributes" : "mainDocAttributes") : current };
  if (inHeader) return { name, list: "mainDocAttributes" };
  return { name, list: inLine ? "subDocAttributes" : current };
}

/** True for a `_system_*` name and for one in the fetched system attributes (ADR 0010). */
export function isSystemAttribute(name: string, known: KnownCommerceAttributes | undefined): boolean {
  return isSystemName(name) || known?.system?.has(name) === true;
}

/**
 * True when a util library may list the name in `attributes`: a `_` name that is not line-only. Util libraries belong to no
 * process, so nothing more can be checked; the save sync collects the same names from the code.
 */
export function isUtilAttributeName(name: string): boolean {
  return name.startsWith("_") && !LINE_ONLY_ATTRIBUTES.has(name);
}
