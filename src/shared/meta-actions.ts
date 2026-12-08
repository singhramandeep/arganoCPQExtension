// Edits to a script's metadata file, expressed on text so the editor can apply them as ordinary edits.

import { assignedNames, readIdentifiers } from "./analysis.ts";
import { createMetaTemplate, metaFromHeader, parseMeta, serializeMeta, suggestParameters, syncDerivedFields } from "./meta.ts";
import type { ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import type { ScriptKind } from "./pathing.ts";

export interface BuildMetadataInput {
  kind: ScriptKind;
  variableName: string;
  source: string;
}

/** Metadata for a script that has none: header first, then what the code reveals, then defaults. */
export function buildMetadata(input: BuildMetadataInput): ScriptMeta {
  const header = metaFromHeader(input.source);
  const program = parse(input.source).program;
  const template = createMetaTemplate(input.kind, input.variableName, header.name ?? input.variableName);
  const parameters = header.parameters ?? (input.kind === "util" ? suggestParameters(program).map((name) => ({ name, type: "String" })) : []);
  return syncDerivedFields({ ...template, parameters, returnType: header.returnType ?? template.returnType }, program);
}

function union(existing: readonly string[] | undefined, added: readonly string[]): string[] {
  return [...new Set([...(existing ?? []), ...added])];
}

function edit(text: string, change: (meta: ScriptMeta) => ScriptMeta): string | null {
  const { meta } = parseMeta(text);
  return meta === null ? null : serializeMeta(change(meta));
}

export function addLibraryToMetaText(text: string, library: string): string | null {
  return edit(text, (meta) => ({ ...meta, libraryFunctions: union(meta.libraryFunctions, [library]) }));
}

/** Declares a new String parameter (the form lets the user change its type afterwards). */
export function addParameterToMetaText(text: string, name: string): string | null {
  return edit(text, (meta) =>
    meta.parameters.some((p) => p.name === name) ? meta : { ...meta, parameters: [...meta.parameters, { name, type: "String" }] },
  );
}

export type AttributeList = "mainDocAttributes" | "subDocAttributes";

export function addAttributeToMetaText(text: string, name: string, list: AttributeList): string | null {
  return edit(text, (meta) => ({ ...meta, [list]: union(meta[list], [name]) }));
}

export interface KnownCommerceAttributes {
  mainDoc: ReadonlySet<string>;
  subDoc: ReadonlySet<string>;
}

/** On-save sync: adds library calls, system attributes, and known CPQ header/line attributes found in code, never removes anything. Null when nothing changes. */
export function syncMetaText(metaText: string, source: string, knownAttributes?: KnownCommerceAttributes): string | null {
  const { meta } = parseMeta(metaText);
  if (meta === null) return null;
  const program = parse(source).program;
  const derived = syncDerivedFields(meta, program);
  const merged: ScriptMeta = { ...meta, libraryFunctions: union(meta.libraryFunctions, derived.libraryFunctions) };
  if (derived.systemAttributes !== undefined) merged.systemAttributes = union(meta.systemAttributes, derived.systemAttributes);
  if (derived.attributes !== undefined) merged.attributes = union(meta.attributes, derived.attributes);
  if (knownAttributes !== undefined && (meta.mainDocAttributes !== undefined || meta.subDocAttributes !== undefined)) {
    const localNames = new Set([...assignedNames(program), ...meta.parameters.map((p) => p.name)]);
    const used = readIdentifiers(program).map((id) => id.name).filter((n) => !localNames.has(n));
    const addedMain = used.filter((n) => knownAttributes.mainDoc.has(n));
    const addedSub = used.filter((n) => knownAttributes.subDoc.has(n));
    if (addedMain.length > 0) merged.mainDocAttributes = union(meta.mainDocAttributes, addedMain);
    if (addedSub.length > 0) merged.subDocAttributes = union(meta.subDocAttributes, addedSub);
  }
  const result = serializeMeta(merged);
  return result === serializeMeta(meta) ? null : result;
}
