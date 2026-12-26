// Edits to a script's metadata file, expressed on text so the editor can apply them as ordinary edits.

import { assignedNames, readIdentifiers, walk } from "./analysis.ts";
import type { Program } from "./ast.ts";
import { ATTRIBUTE_LISTS, correctPlacement } from "./attribute-lists.ts";
import type { AttributeListName, KnownCommerceAttributes } from "./attribute-lists.ts";
import { LINE_ONLY_ATTRIBUTES } from "./attributes.ts";
import { createMetaTemplate, metaFromHeader, NON_PARAMETER_NAMES, parseMeta, serializeMeta, suggestParameters, syncDerivedFields } from "./meta.ts";
import type { MetaParameter, ScriptMeta } from "./meta.ts";
import { parse } from "./parser.ts";
import type { ScriptKind } from "./pathing.ts";
import { returnTypeFor } from "./return-type.ts";

export interface BuildMetadataInput {
  kind: ScriptKind;
  variableName: string;
  source: string;
  knownAttributes?: KnownCommerceAttributes;
  /** Parameters the existing Meta file declares; the header may not have them. */
  declaredParameters?: readonly MetaParameter[];
}

export { LINE_ONLY_ATTRIBUTES };
export { knownCommerceAttributesFrom } from "./attribute-lists.ts";
export type { KnownCommerceAttributes } from "./attribute-lists.ts";

/** Names a commerce script may use as attributes: `bare` (not a local or parameter) and `onLine` (`<loopVar>.name`). */
export function attributeReads(program: Program, parameters: readonly MetaParameter[]): { bare: Set<string>; onLine: Set<string> } {
  const paramNames = new Set(parameters.map((p) => p.name));
  const localAssigned = assignedNames(program);
  const bare = new Set<string>();
  const onLine = new Set<string>();
  for (const id of readIdentifiers(program)) {
    if (!localAssigned.has(id.name) && !paramNames.has(id.name)) bare.add(id.name);
  }
  walk(program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      if (!paramNames.has(node.target.name)) bare.add(node.target.name);
    } else if (node.kind === "Member" && node.object.kind === "Identifier" && node.object.name !== "util" && node.object.name !== "commerce") {
      onLine.add(node.property.name);
    }
  });
  return { bare, onLine };
}

/** The attributes the code uses, per list. A bare name is a header attribute and `<loopVar>.name` a line attribute, unless `correctPlacement` knows better. */
function collectCommerceAttributeNames(program: Program, parameters: readonly MetaParameter[], known?: KnownCommerceAttributes): Record<AttributeListName, string[]> {
  const { bare, onLine } = attributeReads(program, parameters);
  const found: Record<AttributeListName, Set<string>> = { mainDocAttributes: new Set(), subDocAttributes: new Set(), systemAttributes: new Set() };
  if (known !== undefined) {
    const isKnown = (name: string): boolean => known.mainDoc.has(name) || known.subDoc.has(name) || known.system?.has(name) === true;
    const place = (name: string, list: AttributeListName, readOnLine: boolean): void => {
      if (!isKnown(name) || (LINE_ONLY_ATTRIBUTES.has(name) && !readOnLine)) return;
      const right = correctPlacement(name, list, known, readOnLine);
      // Read without its prefix: the code is wrong, and `missing-transaction-prefix` says so.
      if (right.name === name) found[right.list].add(name);
    };
    for (const name of bare) place(name, "mainDocAttributes", false);
    for (const name of onLine) place(name, "subDocAttributes", true);
  } else {
    for (const name of [...bare, ...onLine].filter((n) => !n.startsWith("_"))) {
      if (name.endsWith("_t")) found.mainDocAttributes.add(name);
      else if (name.endsWith("_l")) found.subDocAttributes.add(name);
    }
    for (const name of onLine) if (LINE_ONLY_ATTRIBUTES.has(name)) found.subDocAttributes.add(name);
  }
  return { mainDocAttributes: [...found.mainDocAttributes], subDocAttributes: [...found.subDocAttributes], systemAttributes: [...found.systemAttributes] };
}

/** Metadata for a script that has none: header first, then what the code reveals, then defaults. */
export function buildMetadata(input: BuildMetadataInput): ScriptMeta {
  const header = metaFromHeader(input.source);
  const parsed = parse(input.source);
  const { program } = parsed;
  const template = createMetaTemplate(input.kind, input.variableName, header.name ?? input.variableName);
  const parameters = header.parameters ?? (input.kind === "util" ? suggestParameters(program).map((name) => ({ name, type: "String" })) : []);
  const derived = syncDerivedFields({ ...template, parameters, returnType: returnTypeFor(header.returnType ?? template.returnType, parsed, header.parameters ?? []) }, program);
  if (input.kind === "commerce") {
    const attrs = collectCommerceAttributeNames(program, [...parameters, ...(input.declaredParameters ?? [])], input.knownAttributes);
    const merged: ScriptMeta = {
      ...derived,
      mainDocAttributes: union(derived.mainDocAttributes, attrs.mainDocAttributes),
      subDocAttributes: union(derived.subDocAttributes, attrs.subDocAttributes),
      systemAttributes: union(derived.systemAttributes, attrs.systemAttributes).sort(),
    };
    return correctAttributeLists(merged, program, input.knownAttributes);
  }
  return derived;
}

/** Metadata for a new copy in the Open Workspace. Names that no list explains come from the server, so they are kept apart and not reported. */
export function buildCopyMetadata(input: BuildMetadataInput): ScriptMeta {
  const meta = buildMetadata(input);
  if (input.kind !== "commerce") return meta;
  const { program } = parse(input.source);
  const { bare, onLine } = attributeReads(program, meta.parameters);
  const assigned = assignedNames(program);
  const isOwn = (name: string): boolean => (assigned.has(name) && !/_[tl]$/.test(name)) || NON_PARAMETER_NAMES.has(name.toLowerCase());
  const listed = new Set([...ATTRIBUTE_LISTS.flatMap((list) => meta[list] ?? []), ...meta.parameters.map((p) => p.name)]);
  const names = [...new Set([...bare, ...onLine, ...assigned])].filter((name) => !listed.has(name) && !name.startsWith("_") && !isOwn(name));
  return names.length === 0 ? meta : { ...meta, namesFromCpq: names.sort() };
}

function union(existing: readonly string[] | undefined, added: readonly string[]): string[] {
  return [...new Set([...(existing ?? []), ...added])];
}

/**
 * Moves every entry to the list CPQ expects (and to its BML name). A line-only attribute the code does not read as
 * `line.<name>` is dropped instead of moved. Entries nothing is known about stay where they are.
 */
function correctAttributeLists(meta: ScriptMeta, program: Program, known?: KnownCommerceAttributes): ScriptMeta {
  const { onLine } = attributeReads(program, meta.parameters);
  const next: ScriptMeta = { ...meta };
  const moved: { name: string; list: AttributeListName }[] = [];
  for (const list of ATTRIBUTE_LISTS) {
    const names = meta[list];
    if (names === undefined) continue;
    next[list] = names.filter((name) => {
      const right = correctPlacement(name, list, known, onLine.has(name));
      if (right.name === name && right.list === list) return true;
      if (!LINE_ONLY_ATTRIBUTES.has(name) || onLine.has(name)) moved.push(right);
      return false;
    });
  }
  for (const { name, list } of moved) next[list] = union(next[list], [name]);
  return next;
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

export type AttributeList = AttributeListName;

/** Adds `name` to `list`. With `replaces`, also removes that entry, which moves or renames a misplaced attribute. */
export function addAttributeToMetaText(text: string, name: string, list: AttributeList, replaces?: { name: string; list: AttributeList }): string | null {
  if (!ATTRIBUTE_LISTS.includes(list)) return null;
  return edit(text, (meta) => {
    const cleaned = replaces === undefined || !ATTRIBUTE_LISTS.includes(replaces.list) ? meta : { ...meta, [replaces.list]: (meta[replaces.list] ?? []).filter((n) => n !== replaces.name) };
    // Only this entry: the code is not known here, so any other entry stays for Save to correct.
    const right = correctPlacement(name, list, undefined, false).list;
    return { ...cleaned, [right]: union(cleaned[right], [name]) };
  });
}

/** On-save sync: sets the return type the code gives (when it is certain) and adds library calls, system attributes, and known CPQ header/line attributes found in code. It moves an entry that is in the wrong list and never removes one the code no longer uses. Null when nothing changes. */
export function syncMetaText(metaText: string, source: string, knownAttributes?: KnownCommerceAttributes): string | null {
  const { meta } = parseMeta(metaText);
  if (meta === null) return null;
  const parsed = parse(source);
  const { program } = parsed;
  const derived = syncDerivedFields(meta, program);
  const merged: ScriptMeta = { ...meta, returnType: returnTypeFor(meta.returnType, parsed, meta.parameters), libraryFunctions: union(meta.libraryFunctions, derived.libraryFunctions) };
  if (derived.systemAttributes !== undefined) merged.systemAttributes = union(meta.systemAttributes, derived.systemAttributes);
  if (derived.attributes !== undefined) merged.attributes = union(meta.attributes, derived.attributes);
  if (knownAttributes !== undefined && (meta.mainDocAttributes !== undefined || meta.subDocAttributes !== undefined)) {
    const attrs = collectCommerceAttributeNames(program, meta.parameters, knownAttributes);
    if (attrs.mainDocAttributes.length > 0) merged.mainDocAttributes = union(meta.mainDocAttributes, attrs.mainDocAttributes);
    if (attrs.subDocAttributes.length > 0) merged.subDocAttributes = union(meta.subDocAttributes, attrs.subDocAttributes);
    if (attrs.systemAttributes.length > 0) merged.systemAttributes = union(merged.systemAttributes, attrs.systemAttributes).sort();
  }
  const result = serializeMeta(correctAttributeLists(merged, program, knownAttributes));
  return result === serializeMeta(meta) ? null : result;
}

/** Merges freshly derived fields into existing metadata, preserving manual name, description and parameter types. The return type follows the code when it is certain. */
export function regenerateMetaText(
  existingText: string | null,
  source: string,
  kind: ScriptKind,
  variableName: string,
  knownAttributes?: KnownCommerceAttributes,
  /** The CPQ version of a copy in the Open Workspace: its unknown names are right. */
  cpqCode?: string,
): string {
  const existing = existingText === null ? null : parseMeta(existingText).meta;
  const fresh = buildMetadata({ kind, variableName, source, knownAttributes, declaredParameters: existing?.parameters });
  const namesFromCpq = existing?.namesFromCpq ?? (cpqCode === undefined ? undefined : buildCopyMetadata({ kind, variableName, source: cpqCode, knownAttributes }).namesFromCpq);
  if (existing === null) return serializeMeta({ ...fresh, ...(namesFromCpq === undefined ? {} : { namesFromCpq }) });
  const parsed = parse(source);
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
    returnType: returnTypeFor(existing.returnType, parsed, existing.parameters),
    parameters: mergedParams,
    libraryFunctions: union(existing.libraryFunctions, fresh.libraryFunctions),
    ...(namesFromCpq === undefined ? {} : { namesFromCpq }),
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
  return serializeMeta(correctAttributeLists(merged, parsed.program, knownAttributes));
}
