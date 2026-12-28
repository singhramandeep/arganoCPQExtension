// What the Metadata tab of the Script panel shows and the edits it allows: entries with their "used in code" state, dropdown choices, and add/remove rules.

import { libraryCalls } from "./analysis.ts";
import { correctPlacement, isSystemAttribute, isUtilAttributeName } from "./attribute-lists.ts";
import type { AttributeListName, KnownCommerceAttributes } from "./attribute-lists.ts";
import type { AttributeRow } from "./attribute-notes.ts";
import { attributeReads } from "./meta-actions.ts";
import { parseMeta, serializeMeta, sortedUnique } from "./meta.ts";
import type { MetaParameter, ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import { classifyScriptFile } from "./pathing.ts";
import type { ScriptKind } from "./pathing.ts";

/** `attributes` holds the system attributes of a util library; commerce libraries have `systemAttributes`. */
export type LibraryList = AttributeListName | "attributes" | "libraryFunctions";

/** The last one is only in the copy of a configuration script (`config-meta.ts`). */
export type EditableList = LibraryList | "configAttributes";

export interface ListEntry {
  name: string;
  used: boolean;
  /** Its type, for example. */
  about?: string;
  warning?: string;
}

export interface EditableSection {
  list: EditableList;
  entries: ListEntry[];
  /** Names the add box offers: known ones not yet listed, in the order of the Attributes panel. */
  choices: string[];
  /** What the add box says beside a name. */
  choiceLabels?: Readonly<Record<string, string>>;
}

export interface MetaPanelModel {
  sections: EditableSection[];
  /** False when the process has no attributes.json, so the attribute dropdowns are empty. */
  attributesKnown: boolean;
  /** False until the system attributes are fetched, so that dropdown is empty. */
  systemKnown: boolean;
  /** Only for configuration: the data tables that the code uses. */
  tables?: readonly string[];
}

export interface MetaPanelInput {
  meta: ScriptMeta;
  kind: ScriptKind;
  /** The script's code as it is in the editor. */
  source: string;
  knownAttributes?: KnownCommerceAttributes;
  /** The environment's fetched system attributes, offered in the system list. */
  systemNames?: readonly string[];
  /** The attributes in the order of the Attributes panel, with their Wrong marks. Without it the choices are A-Z. */
  attributeRows?: Partial<Record<AttributeListName, readonly AttributeRow[]>>;
  /** Libraries the script may call, as `util.x` / `commerce.y` (see `availableLibraries`). */
  libraries: readonly string[];
}

export type EditResult = { meta: ScriptMeta } | { error: string };

const EDITABLE_LISTS: Record<ScriptKind, LibraryList[]> = {
  util: ["attributes", "libraryFunctions"],
  commerce: ["mainDocAttributes", "subDocAttributes", "systemAttributes", "libraryFunctions"],
};

export const ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const LIBRARY_NAME = /^(util|commerce)\.[A-Za-z_][A-Za-z0-9_]*$/;

/** The names the code uses, per editable list. */
export function usedNames(meta: ScriptMeta, kind: ScriptKind, source: string, known?: KnownCommerceAttributes): Record<LibraryList, ReadonlySet<string>> {
  const program = parse(source).program;
  const libraries = new Set(libraryCalls(program).map((c) => `${c.kind}.${c.name}`));
  const none: ReadonlySet<string> = new Set();
  const { bare, onLine } = attributeReads(program, meta.parameters);
  if (kind === "util") return { mainDocAttributes: none, subDocAttributes: none, systemAttributes: none, attributes: bare, libraryFunctions: libraries };
  return { mainDocAttributes: bare, subDocAttributes: onLine, systemAttributes: new Set([...bare, ...onLine].filter((name) => isSystemAttribute(name, known))), attributes: none, libraryFunctions: libraries };
}

function knownChoices(list: LibraryList, input: MetaPanelInput): Iterable<string> {
  if (list === "libraryFunctions") {
    const self = `${input.kind}.${input.meta.variableName}`;
    return input.libraries.filter((name) => name !== self && (input.kind === "commerce" || name.startsWith("util.")));
  }
  if (list === "attributes" || list === "systemAttributes") return [...(input.systemNames ?? []), ...(input.knownAttributes?.system ?? [])].filter((name) => attributeError(list, name, input.knownAttributes) === null);
  const names = list === "subDocAttributes" ? input.knownAttributes?.subDoc : input.knownAttributes?.mainDoc;
  return [...(names ?? [])].filter((name) => attributeError(list, name, input.knownAttributes) === null);
}

/** Leaves out Wrong attributes and puts the rest in the panel's order; names the panel does not have come last, A-Z. */
function panelOrder(list: LibraryList, names: readonly string[], input: MetaPanelInput): string[] {
  const rows = list === "libraryFunctions" ? undefined : input.attributeRows?.[list === "attributes" ? "systemAttributes" : list];
  const place = new Map((rows ?? []).map((row, i) => [row.name, row.wrong ? -1 : i]));
  const placeOf = (name: string): number => place.get(name) ?? place.size;
  return names.filter((name) => placeOf(name) !== -1).sort((a, b) => placeOf(a) - placeOf(b));
}

export function buildMetaPanelModel(input: MetaPanelInput): MetaPanelModel {
  const used = usedNames(input.meta, input.kind, input.source, input.knownAttributes);
  const sections = EDITABLE_LISTS[input.kind].map((list): EditableSection => {
    const listed = input.meta[list] ?? [];
    const entries = listed.map((name) => ({ name, used: used[list].has(name) }));
    const choices = panelOrder(list, sortedUnique(knownChoices(list, input)), input).filter((name) => !listed.includes(name));
    return { list, entries, choices };
  });
  return { sections, attributesKnown: input.knownAttributes !== undefined, systemKnown: (input.systemNames ?? []).length > 0 };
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
  list: LibraryList;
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
  systemAttributes: "a System attribute",
};

/** Refuses a name that belongs in another list or has another name in BML; names attributes.json does not know are accepted. */
function attributeError(list: Exclude<LibraryList, "libraryFunctions">, name: string, known?: KnownCommerceAttributes): string | null {
  if (!ATTRIBUTE_NAME.test(name)) return `'${name}' is not a valid attribute name.`;
  if (list === "attributes") return isUtilAttributeName(name) ? null : `A util library can only use system attributes, such as _system_date. ${name} is not one.`;
  const right = correctPlacement(name, list, known, list === "subDocAttributes");
  if (right.list !== list) return `${name} is ${LEVEL_LABEL[right.list]}.`;
  if (list === "systemAttributes" && known?.system !== undefined && !isSystemAttribute(name, known)) {
    return `${name} is not a system attribute of this environment. If it is new in CPQ, run Fetch system attributes again.`;
  }
  return right.name === name ? null : `${name} is called ${right.name} in BML. Add it under that name.`;
}

export function addMetaEntry(meta: ScriptMeta, request: AddRequest): EditResult {
  const name = request.name.trim();
  if (name === "") return { error: "Enter a name to add." };
  if (!EDITABLE_LISTS[request.kind].includes(request.list)) {
    if (request.kind === "commerce") return { error: "Commerce libraries have no such list." };
    if (request.list === "systemAttributes") return { error: "Util libraries keep their system attributes in the attributes list." };
    return { error: `Util libraries have no ${request.list === "subDocAttributes" ? "Line" : "Header"} attributes.` };
  }
  const error = request.list === "libraryFunctions" ? libraryError(request.kind, name) : attributeError(request.list, name, request.knownAttributes);
  if (error !== null) return { error };
  const listed = meta[request.list] ?? [];
  if (listed.includes(name)) return { error: `${name} is already listed.` };
  return { meta: { ...meta, [request.list]: [...listed, name] } };
}

export function removeMetaEntry(meta: ScriptMeta, request: { list: LibraryList; name: string; used: ReadonlySet<string> }): EditResult {
  if (request.used.has(request.name)) return { error: `${request.name} is used in the code. Remove it from the code first.` };
  return { meta: { ...meta, [request.list]: (meta[request.list] ?? []).filter((name) => name !== request.name) } };
}

export type MetadataFormMessage =
  | { type: "add" | "remove"; list: EditableList; name: string }
  | { type: "setFields"; fields: unknown }
  | { type: "generate" | "openText" | "leaveOut" | "include" | "getLatest" | "revert" };

const ALL_EDITABLE_LISTS: ReadonlySet<string> = new Set([...EDITABLE_LISTS.commerce, ...EDITABLE_LISTS.util, "configAttributes"]);

export const isEditableList = (list: unknown): list is EditableList => typeof list === "string" && ALL_EDITABLE_LISTS.has(list);

/** Messages come from the webview page, so they are checked before use. */
export function isMetadataFormMessage(value: unknown): value is MetadataFormMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  if (m.type === "add" || m.type === "remove") return isEditableList(m.list) && typeof m.name === "string";
  return m.type === "setFields" || m.type === "generate" || m.type === "openText" || m.type === "leaveOut" || m.type === "include" || m.type === "getLatest" || m.type === "revert";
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
