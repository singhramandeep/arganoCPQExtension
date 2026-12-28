// Script metadata (`<varName>-meta.json`): parsing, creation, and syncing the fields derived from code.

import { assignedNames, libraryCalls, readIdentifiers } from "./analysis.ts";
import type { Program } from "./ast.ts";
import type { ScriptKind } from "./pathing.ts";

export interface MetaParameter {
  name: string;
  type: string;
}

export interface ScriptMeta {
  name: string;
  variableName: string;
  description: string;
  /** Entries like "util.foo" / "commerce.bar". */
  libraryFunctions: string[];
  returnType: string;
  parameters: MetaParameter[];
  /** Util scripts: system/header attributes used (e.g. `_company_name`). */
  attributes?: string[];
  /** Commerce scripts only. */
  mainDocAttributes?: string[];
  subDocAttributes?: string[];
  systemAttributes?: string[];
  /** Copies in the Open Workspace only: names the CPQ version uses that are in no list. They are not reported. */
  namesFromCpq?: string[];
  /** Copies of configuration scripts only (`config-meta.ts`): the attributes, and the names in the lists that the code does not use yet. */
  configAttributes?: string[];
  addedNames?: string[];
}

export interface ParsedMeta {
  meta: ScriptMeta | null;
  errors: string[];
}

/** Parameter and return types seen in real exports; the metadata form offers these. */
export const META_TYPES = ["String", "Integer", "Float", "Boolean", "Date", "Json", "JsonArray", "String Dictionary", "String[]"] as const;

const LIST_FIELDS = ["attributes", "mainDocAttributes", "subDocAttributes", "systemAttributes", "namesFromCpq", "configAttributes", "addedNames"] as const;
/** Variables CPQ provides to every script without declaring them (lower-case). */
export const NON_PARAMETER_NAMES: ReadonlySet<string> = new Set([
  "transactionline",
  // Oracle's constants (a test compares them with the catalog).
  "bm_cm_rules_location",
  "bm_cm_rules_message",
  "bm_cm_rules_operator",
  "bm_cm_rules_values",
  "bm_configuration_key",
  "bm_default_source_identifier",
  "bm_partner_security_token",
  "bm_prior_configuration_key",
  "bm_prior_root_bom_item",
  "bm_reason_status_approved",
  "bm_reason_status_inactive",
  "bm_reason_status_invalid",
  "bm_reason_status_pending",
  "bm_reason_status_rejected",
  "bm_remote_approval_status_approved",
  "bm_remote_approval_status_custom",
  "bm_remote_approval_status_rejected",
  "bm_sales_root_bom_item",
  "$bm_unchanged_date$",
  "$bm_unchanged_num$",
  "$bm_unchanged_str$",
  "jnan",
  "nan",
]);

/** A name that CPQ knows without a declaration. */
export const isImplicitName = (name: string): boolean => name.startsWith("_") || NON_PARAMETER_NAMES.has(name.toLowerCase());

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringList(raw: Record<string, unknown>, key: string, errors: string[]): string[] | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    errors.push(`"${key}" must be a list of strings`);
    return undefined;
  }
  return value as string[];
}

function readParameters(raw: Record<string, unknown>, errors: string[]): MetaParameter[] {
  const value = raw.parameters ?? [];
  if (!Array.isArray(value)) {
    errors.push('"parameters" must be a list');
    return [];
  }
  const result: MetaParameter[] = [];
  value.forEach((p: unknown, index) => {
    if (isRecord(p) && typeof p.name === "string" && typeof p.type === "string") result.push({ name: p.name, type: p.type });
    else errors.push(`parameters[${index}] needs a string "name" and "type"`);
  });
  return result;
}

export function parseMeta(text: string): ParsedMeta {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { meta: null, errors: [`Meta file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  if (!isRecord(raw)) return { meta: null, errors: ["Meta file must contain a JSON object"] };

  const errors: string[] = [];
  if (typeof raw.variableName !== "string" || raw.variableName === "") errors.push('Missing "variableName"');
  if (typeof raw.returnType !== "string") errors.push('Missing "returnType"');
  const parameters = readParameters(raw, errors);
  const libraryFunctions = readStringList(raw, "libraryFunctions", errors) ?? [];
  const lists = Object.fromEntries(LIST_FIELDS.map((key) => [key, readStringList(raw, key, errors)]));
  if (errors.length > 0) return { meta: null, errors };

  const meta: ScriptMeta = {
    name: typeof raw.name === "string" ? raw.name : String(raw.variableName),
    variableName: String(raw.variableName),
    description: typeof raw.description === "string" ? raw.description : "",
    libraryFunctions,
    returnType: String(raw.returnType),
    parameters,
  };
  for (const key of LIST_FIELDS) {
    const list = lists[key];
    if (list !== undefined) meta[key] = list;
  }
  return { meta, errors: [] };
}

export function serializeMeta(meta: ScriptMeta): string {
  return `${JSON.stringify(meta, null, 2)}\n`;
}

export function createMetaTemplate(kind: ScriptKind, variableName: string, displayName: string, description = ""): ScriptMeta {
  const base = { name: displayName, variableName, description, libraryFunctions: [], returnType: "String", parameters: [] };
  return kind === "util"
    ? { ...base, attributes: [] }
    : { ...base, subDocAttributes: [], mainDocAttributes: [], systemAttributes: [] };
}

/** Reads the `// NAME:`, `// VARNAME:`, `// PARAM:`, `// RETURN:` header the pull tool writes (fallback when no meta file exists). */
export function metaFromHeader(source: string): Partial<ScriptMeta> {
  const result: Partial<ScriptMeta> = {};
  const parameters: MetaParameter[] = [];
  for (const line of source.split(/\r?\n/)) {
    const match = /^\/\/ (NAME|VARNAME|PARAM|RETURN): ?(.*)$/.exec(line);
    if (match === null) {
      if (!line.startsWith("//") && line.trim() !== "") break;
      continue;
    }
    const value = match[2].trim();
    if (match[1] === "NAME") result.name = value;
    else if (match[1] === "VARNAME") result.variableName = value;
    else if (match[1] === "RETURN") result.returnType = value;
    else {
      const typed = /^(.*?)\s*\(([^)]*)\)$/.exec(value);
      parameters.push(typed === null ? { name: value, type: "String" } : { name: typed[1], type: typed[2] });
    }
  }
  if (parameters.length > 0) result.parameters = parameters;
  return result;
}

/** Variables a util script reads but never assigns, in first-use order: candidates for its parameters. */
export function suggestParameters(program: Program): string[] {
  const assigned = assignedNames(program);
  const names: string[] = [];
  for (const id of readIdentifiers(program)) {
    const lower = id.name.toLowerCase();
    if (id.name.startsWith("_") || assigned.has(id.name) || NON_PARAMETER_NAMES.has(lower)) continue;
    if (!names.includes(id.name)) names.push(id.name);
  }
  return names;
}

function isCommerceMeta(meta: ScriptMeta): boolean {
  return meta.systemAttributes !== undefined || meta.mainDocAttributes !== undefined || meta.subDocAttributes !== undefined;
}

export function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

/** Libraries called in the code (as "util.x" / "commerce.y") that the meta file does not declare, sorted. */
export function missingLibraryFunctions(meta: ScriptMeta, program: Program): string[] {
  const declared = new Set(meta.libraryFunctions);
  return sortedUnique(libraryCalls(program).map((c) => `${c.kind}.${c.name}`)).filter((f) => !declared.has(f));
}

/** On-save sync: keeps every declared library (CPQ exports often declare extra ones) and appends the missing ones. */
export function addMissingLibraryFunctions(meta: ScriptMeta, program: Program): ScriptMeta {
  const missing = missingLibraryFunctions(meta, program);
  return missing.length === 0 ? meta : { ...meta, libraryFunctions: [...meta.libraryFunctions, ...missing] };
}

/** Recomputes the fields that can be read from the code (library calls and system attributes). Does not mutate the input. */
export function syncDerivedFields(meta: ScriptMeta, program: Program): ScriptMeta {
  const libraryFunctions = sortedUnique(libraryCalls(program).map((c) => `${c.kind}.${c.name}`));
  const underscored = readIdentifiers(program).map((id) => id.name).filter((n) => n.startsWith("_"));
  if (isCommerceMeta(meta)) {
    return { ...meta, libraryFunctions, systemAttributes: sortedUnique(underscored.filter((n) => n.startsWith("_system_"))) };
  }
  return { ...meta, libraryFunctions, attributes: sortedUnique(underscored) };
}
