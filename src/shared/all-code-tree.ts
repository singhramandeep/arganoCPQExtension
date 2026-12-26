// How the Explorer arranges All Code. The files keep the folders CPQ gives them; only the rows are arranged here. Pure.

export const LIBRARY_FOLDER = "Commerce Library Function";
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
}

const place = (folders: string[], productsStart = 0, productsEnd = 0): Place => ({ folders, productsStart, productsEnd });

function placeOf(segments: readonly string[]): Place {
  const [kind] = segments;
  const between = segments.slice(1, -1);
  if (kind === LIBRARY_FOLDER && between.length > 0) return place([COMMERCE, between[0], LIBRARY_FOLDER, ...between.slice(1)]);
  if (kind === "Commerce Process" && between.length > 0) return place([COMMERCE, between[0], "Rules", ...between.slice(1)]);
  if (kind === "Util Library Function") return place([UTILITY_FOLDER, ...between]);
  const root = segments.slice(0, -1).findIndex(isProductRoot);
  if (/^configuration\b/i.test(kind) && root > 0) {
    const products = segments.slice(root, -1);
    // Some kinds have two parts, for example "Configuration Rule Comment" and "Price Comment".
    return place([CONFIGURATION, ...products, segments.slice(0, root).join(" - ")], 1, 1 + products.length);
  }
  return place([OTHER, ...segments.slice(0, -1)]);
}

export interface ScriptCategory {
  category: "Commerce" | "Configuration" | "Util" | "Other";
  /** The process or the product; empty for a Util library. */
  place: string;
  /** For example "Rules > Access Rule Action". */
  kind: string;
  /** The name of the commerce process as CPQ shows it. */
  process: string | null;
  isLibrary: boolean;
}

/** Where a script belongs, for the Script details panel. `segments` are its folders and its name. */
export function categoryOf(segments: readonly string[]): ScriptCategory {
  const { folders, productsStart, productsEnd } = placeOf(segments);
  const [top, process] = folders;
  if (top === UTILITY_FOLDER) return { category: "Util", place: "", kind: "Util Library Function", process: null, isLibrary: true };
  if (top === COMMERCE) {
    const isLibrary = folders[2] === LIBRARY_FOLDER;
    return { category: "Commerce", place: process, kind: isLibrary ? LIBRARY_FOLDER : folders.slice(2).join(" > "), process, isLibrary };
  }
  if (top === CONFIGURATION) {
    return { category: "Configuration", place: folders.slice(productsStart, productsEnd).join(" > "), kind: folders.slice(productsEnd).join(" > "), process: null, isLibrary: false };
  }
  return { category: "Other", place: "", kind: folders.slice(1).join(" > "), process: null, isLibrary: false };
}

const newFolder = (label: string, isProduct = false): AllCodeFolder => ({ label, isProduct, folders: [], files: [] });

/** Folders of rules before the products below them, both by name. */
function sortFolder(folder: AllCodeFolder): void {
  folder.folders.sort((a, b) => Number(a.isProduct) - Number(b.isProduct) || a.label.localeCompare(b.label));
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

export function arrangeAllCode(files: readonly string[][], { hideLibraries }: { hideLibraries: boolean }): AllCodeFolder {
  const root = newFolder("");
  for (const file of files) {
    if (file.length === 0 || isDeletedScript(file)) continue;
    const { folders, productsStart, productsEnd } = placeOf(file);
    const isLibrary = folders[0] === UTILITY_FOLDER || (folders[0] === COMMERCE && folders[2] === LIBRARY_FOLDER);
    if (hideLibraries && isLibrary) continue;
    let at = root;
    folders.forEach((label, i) => {
      const isProduct = i >= productsStart && i < productsEnd;
      let next = at.folders.find((f) => f.label === label && f.isProduct === isProduct);
      if (next === undefined) {
        next = newFolder(label, isProduct);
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
