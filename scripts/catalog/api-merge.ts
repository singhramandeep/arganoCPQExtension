// Merges what CPQ's function API says into the entries from Oracle's help pages. The API wins on syntax, types and
// category; descriptions, notes and examples that only the help pages have are kept, unless they contradict the API (`wrongTexts`).

import { readParameters } from "../../src/shared/catalog.ts";
import { functionKey } from "../../src/shared/function-library.ts";
import { ADDITIONS, COMMON_PARAMETERS, NEW_FUNCTIONS } from "./api-additions.ts";
import { folderOf } from "./folders.ts";
import type { CatalogEntry, CatalogParameter } from "./parse.ts";

const API_DOC = "https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-common-functions-name-get.html";
/** Page furniture that the help page parser picks up: the footer, and a table note that belongs to another topic. */
const CLUTTER = /What's New \| Customer Support|Copyright ©|^NULL and blank Integer values are treated as separate values:/;
/** Headings whose picture or table is gone, so nothing follows them. */
const EMPTY_HEADING = /^(-OR-|See Also|The basic syntax is:|Examples?( of)?( [\w().]+)?\s*:)$/i;

/** A longer "type" is a sentence, not a type name. */
const LONG_TYPE = 40;
/** Shorter parameter texts say nothing that ours does not. */
const LONG_TEXT = 60;

export type ApiSyntax = Readonly<Record<string, readonly string[]>>;

interface ApiParameter {
  name: string;
  type: string;
  optional: boolean;
}

/** `String f(Date d, [String[] names, [Boolean b]])` as a return type and its parameters. */
export function parseApiSyntax(syntax: string): { returnType: string | null; parameters: ApiParameter[] } {
  const match = /^(?:(\S+) )?([A-Za-z]\w*)\((.*)\)$/.exec(syntax);
  if (match === null) throw new Error(`Unreadable syntax: ${syntax}`);
  const parameters = match[3].startsWith("{") ? [] : match[3].split(",").map((part) => part.trim()).filter((part) => part !== "" && part !== "...");
  return {
    returnType: match[1] ?? null,
    parameters: readParameters(parameters).map(({ text, optional }) => {
      const space = text.lastIndexOf(" ");
      return { name: text.slice(space + 1), type: text.slice(0, Math.max(space, 0)), optional };
    }),
  };
}

const plainName = (name: string): string => name.replace(/[[\]\s_]/g, "").toLowerCase();

function mergeParameters(entry: CatalogEntry, syntaxes: readonly string[], described: Readonly<Record<string, string>>): CatalogParameter[] {
  const api = new Map<string, ApiParameter>();
  for (const syntax of syntaxes) {
    for (const parameter of parseApiSyntax(syntax).parameters) if (!api.has(parameter.name)) api.set(parameter.name, parameter);
  }
  if (api.size === 0) return entry.parameters;
  const samePositions = api.size === entry.parameters.length;
  return [...api.values()].map((parameter, index) => {
    const ours = entry.parameters.find((p) => plainName(p.name) === plainName(parameter.name)) ?? (samePositions ? entry.parameters[index] : undefined);
    return {
      name: parameter.optional ? `[${parameter.name}]` : parameter.name,
      type: parameter.type,
      description: described[parameter.name] ?? (ours?.description || COMMON_PARAMETERS[parameter.name]) ?? "",
    };
  });
}

/** Texts of the help page that the merge would drop, as remarks: the user wants our longer explanations kept. */
function keptTexts(before: CatalogEntry, after: CatalogEntry): string[] {
  const shown = new Set([after.description, ...after.parameters.map((p) => p.description)]);
  const label = (name: string): string => name.replace(/[[\]]/g, "");
  const kept = before.parameters.flatMap((p) => [
    ...(p.type.length > LONG_TYPE ? [`${label(p.name)}: ${p.type}`] : []),
    ...(p.description.length > LONG_TEXT && !shown.has(p.description) ? [`${label(p.name)}: ${p.description}`] : []),
  ]);
  if (!shown.has(before.description) && before.description !== "") kept.push(before.description);
  if (before.returnType !== null && before.returnType.length > LONG_TYPE) kept.push(`Return value: ${before.returnType}`);
  return kept;
}

export function withoutClutter(entry: CatalogEntry): CatalogEntry {
  return {
    ...entry,
    remarks: entry.remarks.filter((r) => !CLUTTER.test(r) && !EMPTY_HEADING.test(r.trim())),
    parameters: entry.parameters.filter((p) => !CLUTTER.test(p.name)),
  };
}

export function mergeApi(source: CatalogEntry, api: ApiSyntax): CatalogEntry {
  const entry = withoutClutter(source);
  const key = functionKey(entry);
  const addition = ADDITIONS[key] ?? {};
  const syntaxes = api[key.toLowerCase()];
  const wrong = (text: string): boolean => (addition.wrongTexts ?? []).some((w) => text.includes(w));
  const examples = [...(addition.examples ?? []), ...entry.examples.filter((e) => !wrong(e))];
  const merged: CatalogEntry = {
    ...entry,
    category: folderOf(entry),
    description: addition.description ?? entry.description,
    examples: [...new Set(examples)],
  };
  if (syntaxes !== undefined) {
    merged.syntaxes = [...syntaxes];
    merged.parameters = mergeParameters(entry, syntaxes, addition.parameters ?? {});
    merged.returnType = parseApiSyntax(syntaxes[0]).returnType;
  }
  if (addition.syntax !== undefined) merged.syntaxes = [addition.syntax];
  if (addition.rules !== undefined) merged.rules = addition.rules;
  if (addition.cautions !== undefined) merged.cautions = addition.cautions;
  // With a syntax from the API, the help page's own return type line is a repeat or a contradiction.
  const remarks = syntaxes === undefined ? entry.remarks : entry.remarks.filter((r) => !/^Return Type:/i.test(r));
  merged.remarks = [...new Set([...keptTexts(entry, merged), ...remarks])].filter((r) => !wrong(r));
  return merged;
}

/** All entries after the merge, with the functions only the API has. */
export function mergeAll(entries: readonly CatalogEntry[], api: ApiSyntax): CatalogEntry[] {
  const added = NEW_FUNCTIONS.map((name): CatalogEntry => ({
    name, category: "Others", sourceUrl: API_DOC, description: "", syntaxes: [], parameters: [], returnType: null, remarks: [], examples: [], hasImageExamples: false,
  }));
  const all = [...entries, ...added];
  const known = new Set(all.map(functionKey));
  const unknown = Object.keys(ADDITIONS).filter((key) => !known.has(key));
  if (unknown.length > 0) throw new Error(`Additions for unknown functions: ${unknown.join(", ")}`);
  return all.map((entry) => mergeApi(entry, api));
}
