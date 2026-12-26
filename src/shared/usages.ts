// Scripts in one environment that use a data table or a commerce attribute, for hovers.

import { assignedNames, readIdentifiers, walk } from "./analysis.ts";
import type { Program } from "./ast.ts";
import { findBmqlStringCalls, parseBmqlQuery } from "./bmql.ts";
import { libraryPrefix } from "./symbols.ts";
import { isSameProcess } from "./selected-processes.ts";
import type { CountedScript } from "./server-scripts.ts";
import type { WorkspaceIndex } from "./workspace-index.ts";

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Of the server scripts only those with the name in their text are parsed: a site has thousands of them. */
function usersOf(index: WorkspaceIndex, fromPath: string, name: string, serverScripts: readonly CountedScript[], uses: (path: string) => boolean): string[] {
  const wanted = name.toLowerCase();
  const mentions = serverScripts.map(({ path }) => path).filter((path) => index.text(path)?.toLowerCase().includes(wanted) === true);
  return [...index.documentPaths(index.rootOf(fromPath)), ...mentions].filter(uses).sort();
}

/** Scripts whose static `bmql("...")` queries read `tableName`. */
export function dataTableUsers(index: WorkspaceIndex, fromPath: string, tableName: string): string[] {
  return usersOf(index, fromPath, tableName, index.serverScripts(index.rootOf(fromPath)), (path) => {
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
  const process = index.processOf(fromPath);
  // The attributes of configuration are not known, and the same name in another process is another attribute.
  const rules = index.serverScripts(index.rootOf(fromPath)).filter((s) => s.process !== null && (process === null || isSameProcess(s.process, process)));
  return usersOf(index, fromPath, name, rules, (path) => {
    const parsed = index.parseOf(path);
    if (parsed === undefined) return false;
    return assignedNames(parsed.program).has(name) || readIdentifiers(parsed.program).some((id) => id.name === name) || hasMemberProperty(parsed.program, name);
  });
}
