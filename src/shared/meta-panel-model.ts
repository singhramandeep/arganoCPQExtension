// What the Metadata panel shows and the edits it allows: entries with their "used in code" state, dropdown choices, and add/remove rules.

import { libraryCalls } from "./analysis.ts";
import { correctPlacement } from "./attribute-lists.ts";
import type { AttributeListName, KnownCommerceAttributes } from "./attribute-lists.ts";
import { attributeReads } from "./meta-actions.ts";
import { parseMeta, serializeMeta, syncDerivedFields } from "./meta.ts";
import type { MetaParameter, ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import { classifyScriptFile } from "./pathing.ts";
import type { ScriptKind } from "./pathing.ts";

export type EditableList = "mainDocAttributes" | "subDocAttributes" | "libraryFunctions";
export type DerivedList = "systemAttributes" | "attributes";

export interface ListEntry {
  name: string;
  used: boolean;
}

export interface EditableSection {
  list: EditableList;
  entries: ListEntry[];
  /** Names the add box offers: known ones not yet listed, sorted. */
  choices: string[];
}

export interface MetaPanelModel {
  sections: EditableSection[];
  /** Read-only: the `_` names the code reads (commerce: `_system_*` only). */
  derived: { list: DerivedList; names: string[] };
  /** False when the process has no attributes.json, so the attribute dropdowns are empty. */
  attributesKnown: boolean;
}

export interface MetaPanelInput {
  meta: ScriptMeta;
  kind: ScriptKind;
  /** The script's code as it is in the editor. */
  source: string;
  knownAttributes?: KnownCommerceAttributes;
  /** Libraries the script may call, as `util.x` / `commerce.y` (see `availableLibraries`). */
  libraries: readonly string[];
}

export type EditResult = { meta: ScriptMeta } | { error: string };

const EDITABLE_LISTS: Record<ScriptKind, EditableList[]> = {
  util: ["libraryFunctions"],
  commerce: ["mainDocAttributes", "subDocAttributes", "libraryFunctions"],
};

const ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LIBRARY_NAME = /^(util|commerce)\.[A-Za-z_][A-Za-z0-9_]*$/;

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

/** The names the code uses, per editable list. */
export function usedNames(meta: ScriptMeta, kind: ScriptKind, source: string): Record<EditableList, Set<string>> {
  const program = parse(source).program;
  const libraries = new Set(libraryCalls(program).map((c) => `${c.kind}.${c.name}`));
  if (kind === "util") return { mainDocAttributes: new Set(), subDocAttributes: new Set(), libraryFunctions: libraries };
  const { bare, onLine } = attributeReads(program, meta.parameters);
  return { mainDocAttributes: bare, subDocAttributes: onLine, libraryFunctions: libraries };
}

function knownChoices(list: EditableList, input: MetaPanelInput): Iterable<string> {
  if (list === "libraryFunctions") {
    const self = `${input.kind}.${input.meta.variableName}`;
    return input.libraries.filter((name) => name !== self && (input.kind === "commerce" || name.startsWith("util.")));
  }
  const names = list === "subDocAttributes" ? input.knownAttributes?.subDoc : input.knownAttributes?.mainDoc;
  return [...(names ?? [])].filter((name) => attributeError(list, name, input.knownAttributes) === null);
}

export function buildMetaPanelModel(input: MetaPanelInput): MetaPanelModel {
  const used = usedNames(input.meta, input.kind, input.source);
  const sections = EDITABLE_LISTS[input.kind].map((list): EditableSection => {
    const listed = input.meta[list] ?? [];
    const entries = listed.map((name) => ({ name, used: used[list].has(name) }));
    const choices = sortedUnique(knownChoices(list, input)).filter((name) => !listed.includes(name));
    return { list, entries, choices };
  });
  const program = parse(input.source).program;
  const derived = syncDerivedFields(input.meta, program);
  const derivedList: DerivedList = input.kind === "commerce" ? "systemAttributes" : "attributes";
  let names = (input.kind === "commerce" ? derived.systemAttributes : derived.attributes) ?? [];
  if (input.kind === "commerce" && input.knownAttributes?.system !== undefined) {
    const { bare, onLine } = attributeReads(program, input.meta.parameters);
    const extra = [...bare, ...onLine].filter((n) => input.knownAttributes?.system?.has(n));
    names = sortedUnique([...names, ...extra]);
  }
  return { sections, derived: { list: derivedList, names }, attributesKnown: input.knownAttributes !== undefined };
}

/** Libraries a script may call: every util library and, for a commerce script, the commerce libraries of its process. */
export function availableLibraries(codePaths: readonly string[], script: { kind: ScriptKind; process: string | null; self: string }): string[] {
  const names: string[] = [];
  for (const path of codePaths) {
    const classified = classifyScriptFile(path);
    if (classified === null || classified.file !== "code") continue;
    const { kind, varName, process } = classified.location;
    if (kind === "util") names.push(`util.${varName}`);
    else if (script.kind === "commerce" && process === script.process) names.push(`commerce.${varName}`);
  }
  return sortedUnique(names).filter((name) => name !== script.self);
}

export interface AddRequest {
  kind: ScriptKind;
  list: EditableList;
  name: string;
  knownAttributes?: KnownCommerceAttributes;
}

function libraryError(kind: ScriptKind, name: string): string | null {
  if (!LIBRARY_NAME.test(name)) return "Enter a library as util.<name> or commerce.<name>.";
  if (kind === "util" && name.startsWith("commerce.")) return "A util library cannot call commerce libraries.";
  return null;
}

const LEVEL_LABEL: Record<AttributeListName, string> = {
  mainDocAttributes: "a Header attribute",
  subDocAttributes: "a Line attribute",
  systemAttributes: "a System attribute, which is listed on its own when the code uses it",
};

/** Refuses a name that belongs in another list or has another name in BML; names attributes.json does not know are accepted. */
function attributeError(list: Exclude<EditableList, "libraryFunctions">, name: string, known?: KnownCommerceAttributes): string | null {
  if (!ATTRIBUTE_NAME.test(name)) return `'${name}' is not a valid attribute name.`;
  const right = correctPlacement(name, list, known, list === "subDocAttributes");
  if (right.list !== list) return `${name} is ${LEVEL_LABEL[right.list]}.`;
  return right.name === name ? null : `${name} is called ${right.name} in BML. Add it under that name.`;
}

export function addMetaEntry(meta: ScriptMeta, request: AddRequest): EditResult {
  const name = request.name.trim();
  if (name === "") return { error: "Enter a name to add." };
  if (!EDITABLE_LISTS[request.kind].includes(request.list)) {
    return { error: `Util libraries have no ${request.list === "subDocAttributes" ? "Line" : "Header"} attributes.` };
  }
  const error = request.list === "libraryFunctions" ? libraryError(request.kind, name) : attributeError(request.list, name, request.knownAttributes);
  if (error !== null) return { error };
  const listed = meta[request.list] ?? [];
  if (listed.includes(name)) return { error: `${name} is already listed.` };
  return { meta: { ...meta, [request.list]: [...listed, name] } };
}

export function removeMetaEntry(meta: ScriptMeta, request: { list: EditableList; name: string; used: ReadonlySet<string> }): EditResult {
  if (request.used.has(request.name)) return { error: `${request.name} is used in the code. Remove it from the code first.` };
  return { meta: { ...meta, [request.list]: (meta[request.list] ?? []).filter((name) => name !== request.name) } };
}

export type MetadataFormMessage =
  | { type: "add" | "remove"; list: EditableList; name: string }
  | { type: "setFields"; fields: unknown }
  | { type: "generate" | "openText" };

const ALL_EDITABLE_LISTS: ReadonlySet<string> = new Set(EDITABLE_LISTS.commerce);

/** Messages come from the webview page, so they are checked before use. */
export function isMetadataFormMessage(value: unknown): value is MetadataFormMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  if (m.type === "add" || m.type === "remove") return typeof m.list === "string" && ALL_EDITABLE_LISTS.has(m.list) && typeof m.name === "string";
  return m.type === "setFields" || m.type === "generate" || m.type === "openText";
}

export interface FormFields {
  name: string;
  description: string;
  returnType: string;
  parameters: MetaParameter[];
}

function isParameter(p: unknown): p is MetaParameter {
  return typeof p === "object" && p !== null && typeof (p as MetaParameter).name === "string" && typeof (p as MetaParameter).type === "string";
}

const TEXT_FIELDS: ReadonlySet<string> = new Set(["name", "description", "returnType"]);

/** At least one form field, each well-typed, and nothing else. */
function isPartialFormFields(value: unknown): value is Partial<FormFields> {
  if (typeof value !== "object" || value === null) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.every(([key, v]) => (TEXT_FIELDS.has(key) ? typeof v === "string" : key === "parameters" && Array.isArray(v) && v.every(isParameter)))
  );
}

/** Applies only the form fields the page sent (untrusted input), so other changes to the file survive, and checks the result is still valid metadata. */
export function applyFormFields(meta: ScriptMeta, fields: unknown): EditResult {
  if (!isPartialFormFields(fields)) return { error: "The form sent fields in an unexpected format." };
  const updated: ScriptMeta = { ...meta, ...fields };
  if (fields.parameters !== undefined) {
    updated.parameters = fields.parameters.map((p) => ({ name: p.name.trim(), type: p.type })).filter((p) => p.name !== "");
  }
  const checked = parseMeta(serializeMeta(updated));
  return checked.meta === null ? { error: checked.errors[0] ?? "The metadata is not valid." } : { meta: checked.meta };
}
