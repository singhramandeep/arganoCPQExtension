// How the Explorer arranges All Code. The files keep the folders CPQ gives them; only the rows are arranged here. Pure.

import { counted } from "./counted.ts";
import { commerceTypeOf, configurationTypeOf, productLevelOf, ruleNameOf, typeKey, typeLabel } from "./script-types.ts";
import type { ChosenTypes, FoundScriptType, ProductLevel } from "./script-types.ts";

export const LIBRARY_FOLDER = "Commerce Library Function";
export const UTIL_LIBRARY = "Util Library Function";
export const UTILITY_FOLDER = "BML Utility";
const COMMERCE = "Commerce";
const CONFIGURATION = "Configuration";
const OTHER = "Other";
const TOP_FOLDERS: readonly string[] = [COMMERCE, CONFIGURATION, UTILITY_FOLDER, OTHER];
/** The root of every product family, product line and model. */
const ALL_PRODUCTS = "allequipment";
/** The whole text, because the name of a real rule can also hold "not found". */
const DELETED_SCRIPT = /^function with id \d+ not found\.?( \(duplicate( \d+)?\))?(\.bml)?$/i;

export interface AllCodeFolder {
  label: string;
  /** A product family, product line or model, or their root. */
  isProduct: boolean;
  /** A Script type that is not in the master list. */
  isUnknownType: boolean;
  /** The variable names of a product, from the root of all products down; only on a product. */
  products?: string[];
  /** The label is the CPQ name of a commerce process. */
  isProcess?: true;
  folders: AllCodeFolder[];
  /** The scripts here, each with its folders and file name below `all-code`. */
  files: string[][];
}

export const isProductRoot = (name: string): boolean => name.trim().toLowerCase() === ALL_PRODUCTS;

/** What CPQ returns for a script that was deleted: its location has no folder and says that it is not found. */
export function isDeletedScript(parts: readonly string[]): boolean {
  return parts.length === 1 && DELETED_SCRIPT.test(parts[0]);
}

interface Place {
  folders: string[];
  /** The folders of products: from this position up to, but not including, `productsEnd`. */
  productsStart: number;
  productsEnd: number;
  /** Null for libraries. */
  found: FoundScriptType | null;
}

const place = (folders: string[], found: FoundScriptType | null, productsStart = 0, productsEnd = 0): Place => ({ folders, productsStart, productsEnd, found });
const typeFolders = ({ group, type }: FoundScriptType): string[] => (group === "" ? [type] : [group, type]);

/** `chosen` is the type the user gave a script of the Open Workspace, in place of the one in its path. */
function placeOf(segments: readonly string[], chosen: FoundScriptType | null = null): Place {
  const [kind] = segments;
  const between = segments.slice(1, -1);
  if (kind === LIBRARY_FOLDER && between.length > 0) return place([COMMERCE, between[0], LIBRARY_FOLDER, ...between.slice(1)], null);
  if (kind === "Commerce Process" && between.length > 1) {
    const found = chosen ?? commerceTypeOf(between.slice(1).join(" - "));
    return place([COMMERCE, between[0], ...typeFolders(found)], found);
  }
  if (kind === UTIL_LIBRARY) return place([UTILITY_FOLDER, ...between], null);
  const root = segments.slice(0, -1).findIndex(isProductRoot);
  if (/^configuration\b/i.test(kind) && root > 0) {
    const products = segments.slice(root, -1);
    // Some kinds have two parts, for example "Configuration Rule Comment" and "Price Comment".
    const found = chosen ?? configurationTypeOf(segments.slice(0, root).join(" - "), segments[segments.length - 1]);
    return place([CONFIGURATION, ...products, ...typeFolders(found)], found, 1, 1 + products.length);
  }
  if (chosen !== null) return place([OTHER, ...typeFolders(chosen)], chosen);
  return place([OTHER, ...segments.slice(0, -1)], { group: "", type: segments.slice(0, -1).join(" > "), isKnown: false });
}

export interface ScriptCategory {
  category: "Commerce" | "Configuration" | "Util" | "Other";
  /** The process or the product; empty for a Util library. */
  place: string;
  /** For example "Access Rule > Access Rule Action". */
  kind: string;
  /** Null for a library. */
  scriptType: FoundScriptType | null;
  /** Only for configuration. */
  level: ProductLevel | null;
  /** The name of the commerce process as CPQ shows it. */
  process: string | null;
  /** The document of a commerce library as CPQ names it, for example "Transaction Line". CPQ does not say it for a rule or an action. */
  document: string | null;
  isLibrary: boolean;
}

/** The name to show where the Rule group is beside it. `name` is that of the file, with or without `.bml`, or that of CPQ. */
export function shownNameOf(name: string, segments: readonly string[]): string {
  const { category, scriptType } = categoryOf(segments);
  if (category !== CONFIGURATION || scriptType === null) return name;
  const extension = /\.bml$/i.exec(name)?.[0] ?? "";
  return `${ruleNameOf(name.slice(0, name.length - extension.length), scriptType.group)}${extension}`;
}

/** Where a script belongs, for the Script details panel. `segments` are its folders and its name. */
export function categoryOf(segments: readonly string[], chosen: FoundScriptType | null = null): ScriptCategory {
  const { folders, productsStart, productsEnd, found: scriptType } = placeOf(segments, chosen);
  const shared = { scriptType, level: null, document: null };
  const [top, process] = folders;
  if (top === UTILITY_FOLDER) return { ...shared, category: "Util", place: "", kind: UTIL_LIBRARY, process: null, isLibrary: true };
  if (top === COMMERCE) {
    const isLibrary = folders[2] === LIBRARY_FOLDER;
    return { ...shared, category: "Commerce", place: process, kind: isLibrary ? LIBRARY_FOLDER : folders.slice(2).join(" > "), process, document: isLibrary ? (folders[3] ?? null) : null, isLibrary };
  }
  if (top === CONFIGURATION) {
    return { ...shared, level: productLevelOf(productsEnd - productsStart - 1), category: "Configuration", place: folders.slice(productsStart, productsEnd).join(" > "), kind: folders.slice(productsEnd).join(" > "), process: null, isLibrary: false };
  }
  return { ...shared, category: "Other", place: "", kind: folders.slice(1).join(" > "), process: null, isLibrary: false };
}

/** The products in the place of a configuration script, from the root of all products down; empty for every other script. */
export function productsOf(segments: readonly string[]): string[] {
  const { folders, productsStart, productsEnd } = placeOf(segments);
  return folders.slice(productsStart, productsEnd);
}

/** Every product family, line and model with a rule, each with the products above it, sorted; the root of all products first. */
export function productsIn(files: readonly (readonly string[])[]): string[][] {
  const found = new Map<string, string[]>();
  for (const file of files) {
    const { folders, productsStart, productsEnd } = placeOf(file);
    for (let end = productsStart + 1; end <= productsEnd; end++) found.set(folders.slice(productsStart, end).join("/"), folders.slice(productsStart, end));
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([, products]) => products);
}

/** The Script types that are not in the master list, sorted, each once. */
export function unknownTypesIn(files: readonly (readonly string[])[]): FoundScriptType[] {
  const unknown = files.flatMap((file) => {
    const { found } = placeOf(file);
    return found === null || found.isKnown || found.type === "" ? [] : [[typeLabel(found), found] as const];
  });
  return [...new Map(unknown)].sort(([a], [b]) => a.localeCompare(b)).map(([, found]) => found);
}

const newFolder = (label: string, isProduct = false, isUnknownType = false): AllCodeFolder => ({ label, isProduct, isUnknownType, folders: [], files: [] });

/** The libraries first, then folders of rules before the products below them, by name. */
function sortFolder(folder: AllCodeFolder): void {
  folder.folders.sort((a, b) => Number(b.label === LIBRARY_FOLDER) - Number(a.label === LIBRARY_FOLDER) || Number(a.isProduct) - Number(b.isProduct) || a.label.localeCompare(b.label));
  folder.files.sort((a, b) => a[a.length - 1].localeCompare(b[b.length - 1]));
  folder.folders.forEach(sortFolder);
}

/** CPQ puts the libraries of a process below its main document. One such folder says nothing, so its libraries move up. */
function liftOnlyDocument(library: AllCodeFolder): void {
  if (library.files.length > 0 || library.folders.length !== 1) return;
  const [only] = library.folders;
  library.folders = only.folders;
  library.files = only.files;
}

export interface ShownScripts {
  hideLibraries: boolean;
  /** True for a script of a commerce process that is not selected. */
  isExcluded?: (segments: readonly string[]) => boolean;
  chosenTypes?: ChosenTypes;
}

type HiddenReason = "deleted" | "excluded" | "library";

function hiddenReason(file: readonly string[], { hideLibraries, isExcluded }: ShownScripts): HiddenReason | null {
  if (file.length === 0 || isDeletedScript(file)) return "deleted";
  if (isExcluded?.(file) === true) return "excluded";
  return hideLibraries && categoryOf(file).isLibrary ? "library" : null;
}

export const scriptCount = ({ folders, files }: AllCodeFolder): number => folders.reduce((sum, folder) => sum + scriptCount(folder), files.length);

/** What CPQ's search found when All Code was made, and what was not written. */
export interface AllCodeTotals {
  found: number;
  deleted: number;
  withoutCode: number;
}

/** `1,640 of 1,700 scripts`, with the reasons for the difference. `totals` is null for a download that did not keep them. */
export function allCodeCount(files: readonly string[][], shown: ShownScripts, totals: AllCodeTotals | null): { text: string; reasons: string[] } {
  const hidden = { deleted: totals?.deleted ?? 0, excluded: 0, library: 0 };
  let visible = 0;
  for (const file of files) {
    const reason = hiddenReason(file, shown);
    if (reason === null) visible++;
    else hidden[reason]++;
  }
  const found = totals?.found ?? files.length;
  const reasons = [
    hidden.deleted > 0 ? `${counted(hidden.deleted, "script")} deleted in CPQ` : "",
    (totals?.withoutCode ?? 0) > 0 ? `${counted(totals?.withoutCode ?? 0, "result")} without code` : "",
    hidden.excluded > 0 ? `${counted(hidden.excluded, "script")} of commerce processes that are not selected` : "",
    hidden.library > 0 ? `${counted(hidden.library, "library", "libraries")} hidden by the setting` : "",
  ].filter((reason) => reason !== "");
  return { text: visible === found ? counted(found, "script") : `${visible.toLocaleString("en-US")} of ${counted(found, "script")}`, reasons };
}

export function arrangeAllCode(files: readonly string[][], shown: ShownScripts): AllCodeFolder {
  const root = newFolder("");
  for (const file of files) {
    if (hiddenReason(file, shown) !== null) continue;
    const { folders, productsStart, productsEnd, found } = placeOf(file, shown.chosenTypes?.get(typeKey(file)));
    let at = root;
    folders.forEach((label, i) => {
      const isProduct = i >= productsStart && i < productsEnd;
      let next = at.folders.find((f) => f.label === label && f.isProduct === isProduct);
      if (next === undefined) {
        next = newFolder(label, isProduct, found?.isKnown === false && i > 0 && i === folders.length - 1);
        if (isProduct) next.products = folders.slice(productsStart, i + 1);
        if (i === 1 && folders[0] === COMMERCE) next.isProcess = true;
        at.folders.push(next);
      }
      at = next;
    });
    at.files.push(file);
  }
  for (const process of root.folders.find((f) => f.label === COMMERCE)?.folders ?? []) {
    process.folders.filter((f) => f.label === LIBRARY_FOLDER).forEach(liftOnlyDocument);
  }
  sortFolder(root);
  root.folders.sort((a, b) => TOP_FOLDERS.indexOf(a.label) - TOP_FOLDERS.indexOf(b.label));
  return root;
}
