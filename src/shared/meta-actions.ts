// Edits to a script's metadata file, expressed on text so the editor can apply them as ordinary edits.

import { assignedNames, readIdentifiers, walk } from "./analysis.ts";
import type { Program } from "./ast.ts";
import { createMetaTemplate, metaFromHeader, parseMeta, serializeMeta, suggestParameters, syncDerivedFields } from "./meta.ts";
import type { MetaParameter, ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import type { ScriptKind } from "./pathing.ts";

export interface KnownCommerceAttributes {
  mainDoc: ReadonlySet<string>;
  subDoc: ReadonlySet<string>;
}

export interface BuildMetadataInput {
  kind: ScriptKind;
  variableName: string;
  source: string;
  knownAttributes?: KnownCommerceAttributes;
}

function collectCommerceAttributeNames(
  program: Program,
  parameters: readonly MetaParameter[],
  knownAttributes?: KnownCommerceAttributes,
): { mainDoc: string[]; subDoc: string[] } {
  const paramNames = new Set(parameters.map((p) => p.name));
  const localAssigned = assignedNames(program);
  const candidates = new Set<string>();
  for (const id of readIdentifiers(program)) {
    if (!localAssigned.has(id.name) && !paramNames.has(id.name)) candidates.add(id.name);
  }
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      candidates.add(node.target.name);
    } else if (node.kind === "Member" && node.object.kind === "Identifier" && node.object.name !== "util" && node.object.name !== "commerce") {
      candidates.add(node.property.name);
    }
  });
  const mainDoc: string[] = [];
  const subDoc: string[] = [];
  for (const name of candidates) {
    if (knownAttributes !== undefined) {
      if (knownAttributes.mainDoc.has(name)) mainDoc.push(name);
      else if (knownAttributes.subDoc.has(name)) subDoc.push(name);
    } else if (!name.startsWith("_")) {
      if (name.endsWith("_t")) mainDoc.push(name);
      else if (name.endsWith("_l")) subDoc.push(name);
    }
  }
  return { mainDoc, subDoc };
}

/** Metadata for a script that has none: header first, then what the code reveals, then defaults. */
export function buildMetadata(input: BuildMetadataInput): ScriptMeta {
  const header = metaFromHeader(input.source);
  const program = parse(input.source).program;
  const template = createMetaTemplate(input.kind, input.variableName, header.name ?? input.variableName);
  const parameters = header.parameters ?? (input.kind === "util" ? suggestParameters(program).map((name) => ({ name, type: "String" })) : []);
  const derived = syncDerivedFields({ ...template, parameters, returnType: header.returnType ?? template.returnType }, program);
  if (input.kind === "commerce") {
    const attrs = collectCommerceAttributeNames(program, parameters, input.knownAttributes);
    return {
      ...derived,
      mainDocAttributes: union(derived.mainDocAttributes, attrs.mainDoc),
      subDocAttributes: union(derived.subDocAttributes, attrs.subDoc),
    };
  }
  return derived;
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
    const attrs = collectCommerceAttributeNames(program, meta.parameters, knownAttributes);
    if (attrs.mainDoc.length > 0) merged.mainDocAttributes = union(meta.mainDocAttributes, attrs.mainDoc);
    if (attrs.subDoc.length > 0) merged.subDocAttributes = union(meta.subDocAttributes, attrs.subDoc);
  }
  const result = serializeMeta(merged);
  return result === serializeMeta(meta) ? null : result;
}

/** Merges freshly derived fields into existing metadata, preserving manual name, description, returnType, and parameter types. */
export function regenerateMetaText(
  existingText: string | null,
  source: string,
  kind: ScriptKind,
  variableName: string,
  knownAttributes?: KnownCommerceAttributes,
): string {
  const fresh = buildMetadata({ kind, variableName, source, knownAttributes });
  if (existingText === null) return serializeMeta(fresh);
  const { meta: existing } = parseMeta(existingText);
  if (existing === null) return serializeMeta(fresh);
  const existingParams = new Map(existing.parameters.map((p) => [p.name, p]));
  const mergedParams: MetaParameter[] = [...existing.parameters];
  for (const param of fresh.parameters) {
    if (!existingParams.has(param.name)) mergedParams.push(param);
  }
  const merged: ScriptMeta = {
    ...fresh,
    name: existing.name,
    variableName,
    description: existing.description,
    returnType: existing.returnType,
    parameters: mergedParams,
    libraryFunctions: union(existing.libraryFunctions, fresh.libraryFunctions),
  };
  if (existing.attributes !== undefined || fresh.attributes !== undefined) {
    merged.attributes = union(existing.attributes, fresh.attributes ?? []);
  }
  if (existing.mainDocAttributes !== undefined || fresh.mainDocAttributes !== undefined) {
    merged.mainDocAttributes = union(existing.mainDocAttributes, fresh.mainDocAttributes ?? []);
  }
  if (existing.subDocAttributes !== undefined || fresh.subDocAttributes !== undefined) {
    merged.subDocAttributes = union(existing.subDocAttributes, fresh.subDocAttributes ?? []);
  }
  if (existing.systemAttributes !== undefined || fresh.systemAttributes !== undefined) {
    merged.systemAttributes = union(existing.systemAttributes, fresh.systemAttributes ?? []);
  }
  return serializeMeta(merged);
}
