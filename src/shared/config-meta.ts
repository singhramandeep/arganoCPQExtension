// What a configuration script uses, and the metadata file of its copy in the Open Workspace. The code decides the lists;
// the file only adds the names that the user wrote down and the code does not use yet. CPQ never gets the file. Pure.

import { assignedNames, libraryCalls, readIdentifiers, variablesInText } from "./analysis.ts";
import { bmlTypeOf } from "./config-attributes.ts";
import type { ConfigAttribute, UsableAttributes } from "./config-attributes.ts";
import { analyzeBmqlSql, extractBmqlQueries } from "./data-table-usage.ts";
import { isImplicitName, sortedUnique } from "./meta.ts";
import type { ScriptMeta } from "./meta.ts";
import { ATTRIBUTE_NAME } from "./meta-panel-model.ts";
import type { EditResult, ListEntry, MetaPanelModel } from "./meta-panel-model.ts";
import { parse } from "./parser.ts";

export interface ConfigUse {
  attributes: string[];
  libraries: string[];
  tables: string[];
}

/** A name that the script reads and never gives a value to is an attribute; also in the text of a query. */
export function configUse(code: string): ConfigUse {
  const { program } = parse(code);
  const own = assignedNames(program);
  const queries = extractBmqlQueries(program, code).map((q) => q.sql);
  const read = [...readIdentifiers(program).map((id) => id.name), ...queries.flatMap((sql) => [...variablesInText(sql)])];
  return {
    attributes: sortedUnique(read.filter((name) => !own.has(name) && !isImplicitName(name))),
    libraries: sortedUnique(libraryCalls(program).map((c) => `${c.kind}.${c.name}`)),
    tables: sortedUnique(queries.flatMap((sql) => analyzeBmqlSql(sql)?.tables.map((t) => t.name) ?? [])),
  };
}

const isLibraryName = (name: string): boolean => name.includes(".");

/** The metadata that belongs to `code`. A name that left the code leaves the lists; one that the user added stays until the code uses it. */
export function configMeta(code: string, variableName: string, old: ScriptMeta | null): ScriptMeta {
  const use = configUse(code);
  const used = new Set([...use.attributes, ...use.libraries]);
  const added = sortedUnique((old?.addedNames ?? []).filter((name) => !used.has(name)));
  return {
    name: old?.name ?? variableName,
    variableName,
    description: old?.description ?? "",
    libraryFunctions: sortedUnique([...use.libraries, ...added.filter(isLibraryName)]),
    returnType: "",
    parameters: [],
    configAttributes: sortedUnique([...use.attributes, ...added.filter((name) => !isLibraryName(name))]),
    ...(added.length > 0 && { addedNames: added }),
  };
}

export type ConfigList = "configAttributes" | "libraryFunctions";

/** Any attribute name is accepted, because the list on this computer can be old; the form warns about one that is not found. */
export function addConfigName(meta: ScriptMeta, list: ConfigList, typed: string): EditResult {
  const name = typed.trim();
  if (name === "") return { error: "Enter a name to add." };
  if (list === "libraryFunctions" && !/^util\.[A-Za-z_]\w*$/.test(name)) return { error: "Enter a library as util.<name>. Configuration can only call Util libraries." };
  if (list === "configAttributes" && !ATTRIBUTE_NAME.test(name)) return { error: `'${name}' is not a valid attribute name.` };
  if (list === "configAttributes" && isImplicitName(name)) return { error: `CPQ always knows ${name}, so it does not belong in this list.` };
  if ((meta[list] ?? []).includes(name)) return { error: `${name} is already listed.` };
  return { meta: { ...meta, addedNames: [...(meta.addedNames ?? []), name] } };
}

export function removeConfigName(meta: ScriptMeta, name: string, code: string): EditResult {
  const { attributes, libraries } = configUse(code);
  if ([...attributes, ...libraries].includes(name)) return { error: `${name} is used in the code. Remove it from the code first.` };
  return { meta: { ...meta, addedNames: (meta.addedNames ?? []).filter((n) => n !== name) } };
}

export const NOT_IN_PRODUCT = "Not found in this product, its line or its family, or in All Products.";

const typeText = (attribute: ConfigAttribute): string => bmlTypeOf(attribute) ?? (attribute.displayType || attribute.type);

export interface ConfigModelInput {
  meta: ScriptMeta;
  code: string;
  /** Null when the configuration attributes are not fetched. */
  usable: UsableAttributes | null;
  /** The names that the CPQ version uses: they are right, also when no list has them. */
  cpqNames: ReadonlySet<string>;
  /** `util.x` of this environment. */
  libraries: readonly string[];
}

export function configModel({ meta, code, usable, cpqNames, libraries }: ConfigModelInput): MetaPanelModel {
  const use = configUse(code);
  const used = new Set([...use.attributes, ...use.libraries]);
  // The best match comes first, so the first one with a name wins, as in the hover.
  const known = new Map<string, ConfigAttribute>();
  for (const { attribute } of usable?.attributes ?? []) if (!known.has(attribute.variableName)) known.set(attribute.variableName, attribute);
  const attributeEntry = (name: string): ListEntry => {
    const attribute = known.get(name);
    const entry = { name, used: used.has(name) };
    if (attribute !== undefined) return { ...entry, about: typeText(attribute) };
    if (usable === null || usable.missing === "unknown" || cpqNames.has(name)) return entry;
    return usable.missing === "wrong" ? { ...entry, warning: NOT_IN_PRODUCT } : { ...entry, about: "Perhaps an attribute of All Products" };
  };
  const attributes = meta.configAttributes ?? [];
  const names = [...known.keys()].filter((name) => !attributes.includes(name));
  const labels = Object.fromEntries(names.flatMap((name) => {
    const attribute = known.get(name);
    return attribute === undefined ? [] : [[name, [typeText(attribute), attribute.label].filter((t) => t !== "" && t !== name).join(", ")]];
  }));
  return {
    sections: [
      { list: "configAttributes", entries: attributes.map(attributeEntry), choices: names, choiceLabels: labels },
      { list: "libraryFunctions", entries: meta.libraryFunctions.map((name) => ({ name, used: used.has(name) })), choices: libraries.filter((name) => !meta.libraryFunctions.includes(name)) },
    ],
    attributesKnown: usable !== null,
    systemKnown: true,
    tables: use.tables,
  };
}
