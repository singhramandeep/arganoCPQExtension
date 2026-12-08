// Edits to a script's metadata file, expressed on text so the editor can apply them as ordinary edits.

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

/** On-save sync: adds library calls and system attributes found in the code, never removes anything. Null when nothing changes. */
export function syncMetaText(metaText: string, source: string): string | null {
  const { meta } = parseMeta(metaText);
  if (meta === null) return null;
  const derived = syncDerivedFields(meta, parse(source).program);
  const merged: ScriptMeta = { ...meta, libraryFunctions: union(meta.libraryFunctions, derived.libraryFunctions) };
  if (derived.systemAttributes !== undefined) merged.systemAttributes = union(meta.systemAttributes, derived.systemAttributes);
  if (derived.attributes !== undefined) merged.attributes = union(meta.attributes, derived.attributes);
  const result = serializeMeta(merged);
  return result === serializeMeta(meta) ? null : result;
}
