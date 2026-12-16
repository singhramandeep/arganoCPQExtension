// Scripts in one environment that use a data table or a commerce attribute, for hovers.

import { assignedNames, readIdentifiers, walk } from "./analysis.ts";
import type { Program } from "./ast.ts";
import { findBmqlStringCalls, parseBmqlQuery } from "./bmql.ts";
import { libraryPrefix } from "./symbols.ts";
import type { WorkspaceIndex } from "./workspace-index.ts";

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function usersOf(index: WorkspaceIndex, fromPath: string, uses: (path: string) => boolean): string[] {
  return index.documentPaths(index.rootOf(fromPath)).filter(uses).sort();
}

/** Scripts whose static `bmql("...")` queries read `tableName`. */
export function dataTableUsers(index: WorkspaceIndex, fromPath: string, tableName: string): string[] {
  return usersOf(index, fromPath, (path) => {
    const parsed = index.parseOf(path);
    const text = index.text(path);
    if (parsed === undefined || text === undefined) return false;
    return findBmqlStringCalls(parsed.program, text).some((call) => {
      const table = parseBmqlQuery(call.sql)?.table;
      return table !== null && table !== undefined && sameName(table.name, tableName);
    });
  });
}

function hasMemberProperty(program: Program, name: string): boolean {
  let found = false;
  walk(program, (node) => {
    if (!found && node.kind === "Member" && node.object.kind === "Identifier" && libraryPrefix(node.object.name) === null && node.property.name === name) {
      found = true;
    }
  });
  return found;
}

/** Scripts that read or write the attribute `name` (bare or as `<loopVar>.<name>`). */
export function attributeUsers(index: WorkspaceIndex, fromPath: string, name: string): string[] {
  return usersOf(index, fromPath, (path) => {
    const parsed = index.parseOf(path);
    if (parsed === undefined) return false;
    return assignedNames(parsed.program).has(name) || readIdentifiers(parsed.program).some((id) => id.name === name) || hasMemberProperty(parsed.program, name);
  });
}
