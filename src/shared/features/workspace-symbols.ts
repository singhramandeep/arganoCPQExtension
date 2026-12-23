// Pure model for workspace symbol search (Ctrl+T): libraries, commerce attributes and data tables in every
// environment of the workspace. No VS Code or LSP imports; the server maps the result to protocol types.

import { splitAttributes } from "../attribute-lists.ts";
import { isBmlPath } from "../file-kinds.ts";
import { escapeRegExp } from "../regex.ts";
import type { WorkspaceIndex } from "../workspace-index.ts";

export const WORKSPACE_SYMBOL_LIMIT = 200;

/** Client to server: the `.bml` file now being edited (or null), so its environment ranks first. */
export const ACTIVE_EDITOR_NOTIFICATION = "argano/activeEditor";

export type WorkspaceSymbolKind = "library" | "attribute" | "dataTable";

export interface WorkspaceSymbolItem {
  name: string;
  kind: WorkspaceSymbolKind;
  /** "Customer / Environment" of the environment the symbol comes from. */
  container: string;
  /** Environment root folder, used to rank the active environment first. */
  root: string;
  /** Commerce process for attributes; null for System attributes, libraries and data tables. */
  process: string | null;
  /** File to open: the `.bml` for a library, otherwise the `attributes.json`, `system-attributes.json` or `dataTables.json`. */
  path: string;
  /** Zero-based line of the entry in `path`; 0 for libraries, which open at the top. */
  line: number;
}

export interface WorkspaceSymbolQuery {
  query: string;
  /** The file the user is editing, if any; its environment ranks first. */
  activePath?: string;
  limit?: number;
}

const KIND_ORDER: Record<WorkspaceSymbolKind, number> = { library: 0, attribute: 1, dataTable: 2 };

/** The active file's path when it is a `.bml` script, otherwise null. */
export function activeBmlPathOf(fsPath: string | undefined): string | null {
  return fsPath !== undefined && isBmlPath(fsPath) ? fsPath : null;
}

/** "Customer / Environment" from an environment root such as `<workspace>/<customer>/<environment>`. */
export function environmentLabel(root: string): string {
  return root.split("/").filter((s) => s !== "").slice(-2).join(" / ");
}

/**
 * Zero-based line of the entry whose `"key": "value"` pair sits closest to the top of the JSON file.
 * A column that repeats a table's name is indented deeper, so the table's own entry wins.
 */
export function lineOfKeyValue(text: string, key: string, value: string): number {
  const jsonValue = escapeRegExp(JSON.stringify(value).slice(1, -1));
  const pattern = new RegExp(`^([ \\t]*)"${escapeRegExp(key)}"[ \\t]*:[ \\t]*"${jsonValue}"`, "gm");
  let best: { indent: number; line: number } | undefined;
  for (const match of text.matchAll(pattern)) {
    const indent = match[1].length;
    if (best === undefined || indent < best.indent) best = { indent, line: text.slice(0, match.index).split("\n").length - 1 };
  }
  return best?.line ?? 0;
}

function libraryItems(index: WorkspaceIndex): WorkspaceSymbolItem[] {
  return index.entries().flatMap((entry) => {
    if (!entry.hasCode) return [];
    const root = index.rootOf(entry.codePath);
    const name = entry.meta?.variableName || entry.location.varName;
    return [{ name, kind: "library", container: environmentLabel(root), root, process: entry.location.process, path: entry.codePath, line: 0 }];
  });
}

function attributeItems(index: WorkspaceIndex): WorkspaceSymbolItem[] {
  const systemFiles = index.allSystemAttributeFiles();
  const systemItems = systemFiles.flatMap(({ path, root, attributes, text }) =>
    attributes.map(({ variableName: name }) => ({ name, kind: "attribute" as const, container: environmentLabel(root), root, process: null, path, line: lineOfKeyValue(text, "variableName", name) })),
  );
  const processItems = index.allAttributeFiles().flatMap(({ path, root, file, text }) => {
    const fetched = systemFiles.find((f) => f.root === root)?.attributes;
    const { header, line, system } = splitAttributes(file, fetched);
    // The fetched System attributes are listed once per environment, above.
    const seen = new Set((fetched ?? []).map((a) => a.variableName));
    const items: WorkspaceSymbolItem[] = [];
    for (const { attribute, dataName } of [...header, ...line, ...system.map((attribute) => ({ attribute, dataName: undefined }))]) {
      const name = attribute.variableName;
      if (seen.has(name)) continue;
      seen.add(name);
      items.push({ name, kind: "attribute", container: environmentLabel(root), root, process: file.processVarName, path, line: lineOfKeyValue(text, "variableName", dataName ?? name) });
    }
    return items;
  });
  return [...systemItems, ...processItems];
}

function dataTableItems(index: WorkspaceIndex): WorkspaceSymbolItem[] {
  return index.allDataTableFiles().flatMap(({ path, root, file, text }) =>
    file.tables.map((table) => ({
      name: table.name,
      kind: "dataTable" as const,
      container: environmentLabel(root),
      root,
      process: null,
      path,
      line: lineOfKeyValue(text, "name", table.name),
    })),
  );
}

function matches(item: WorkspaceSymbolItem, query: string): boolean {
  return query === "" || item.name.toLowerCase().includes(query);
}

function compareItems(a: WorkspaceSymbolItem, b: WorkspaceSymbolItem, activeRoot: string | undefined): number {
  const activeA = a.root === activeRoot ? 0 : 1;
  const activeB = b.root === activeRoot ? 0 : 1;
  if (activeA !== activeB) return activeA - activeB;
  const byName = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  if (byName !== 0) return byName;
  if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  return a.container.localeCompare(b.container);
}

/** Every library, attribute and data table whose name contains the query, ranked and capped. */
export function workspaceSymbols(index: WorkspaceIndex, input: WorkspaceSymbolQuery): WorkspaceSymbolItem[] {
  const query = input.query.trim().toLowerCase();
  const activeRoot = input.activePath === undefined ? undefined : index.rootOf(input.activePath);
  const limit = input.limit ?? WORKSPACE_SYMBOL_LIMIT;
  return [...libraryItems(index), ...attributeItems(index), ...dataTableItems(index)]
    .filter((item) => matches(item, query))
    .sort((a, b) => compareItems(a, b, activeRoot))
    .slice(0, limit);
}
