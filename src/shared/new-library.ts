// Where a new library script goes and what it starts with.

import { isReserved } from "./keywords.ts";
import { createMetaTemplate, serializeMeta } from "./meta.ts";
import type { ScriptKind } from "./pathing.ts";
import { normalizePath } from "./pathing.ts";
import type { WorkspaceIndex } from "./workspace-index.ts";

export interface NewLibraryInput {
  kind: ScriptKind;
  /** The environment folder, e.g. `<workspace>/<customer>/<environment>`. */
  root: string;
  varName: string;
  displayName: string;
  description?: string;
  authorName?: string;
  createdDate?: string;
  /** Commerce only. */
  process?: string;
  level?: string;
}

export interface NewLibraryFiles {
  dir: string;
  codePath: string;
  metaPath: string;
  codeText: string;
  metaText: string;
}

/** What the explorer knows when "New Library" is run from the Util Libraries, Commerce or commerce process node. */
export interface NewLibraryPreset {
  kind: ScriptKind;
  /** The environment folder of the group. */
  root: string;
  customerName: string;
  environmentName: string;
  /** The commerce process, when the command was run on one. */
  process?: string;
}

export interface LibraryGroupNode {
  groupKind?: string;
  processVarName?: string;
  envPath?: string;
  customerName?: string;
  environmentName?: string;
}

const GROUP_KINDS: Readonly<Record<string, ScriptKind>> = { util: "util", commerce: "commerce", commerceProcess: "commerce" };

/** The preset for a Util Libraries, Commerce or commerce process node, or undefined when the command was not run from one. */
export function libraryPresetForGroup(node: LibraryGroupNode | undefined): NewLibraryPreset | undefined {
  const kind = node?.groupKind === undefined ? undefined : GROUP_KINDS[node.groupKind];
  if (kind === undefined || node?.envPath === undefined || node.customerName === undefined || node.environmentName === undefined) return undefined;
  return { kind, root: node.envPath, customerName: node.customerName, environmentName: node.environmentName, ...(node.processVarName === undefined ? {} : { process: node.processVarName }) };
}

export function validateVariableName(name: string): string | null {
  if (name === "") return "A variable name is required.";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return "Use letters, digits and underscores, starting with a letter or underscore.";
  if (isReserved(name) || name.toLowerCase() === "util" || name.toLowerCase() === "commerce") return `'${name}' is a reserved word.`;
  return null;
}

export function normalizeLibraryVarName(kind: ScriptKind, varName: string): string {
  return kind === "commerce" && !varName.endsWith("_c") ? `${varName}_c` : varName;
}

function sanitizeHeaderLine(value: string): string {
  return value.trim().replace(/\*\//g, "* /").replace(/\r?\n/g, " ");
}

/** Builds the top block comment for a newly created library script, omitting empty fields. */
export function libraryHeaderComment(input: { description?: string; authorName?: string; createdDate?: string }): string {
  const lines: string[] = [];
  if (input.description?.trim()) lines.push(` * Description: ${sanitizeHeaderLine(input.description)}`);
  if (input.authorName?.trim()) lines.push(` * Author: ${sanitizeHeaderLine(input.authorName)}`);
  if (input.createdDate?.trim()) lines.push(` * Created: ${sanitizeHeaderLine(input.createdDate)}`);
  return lines.length === 0 ? "" : `/*\n${lines.join("\n")}\n */\n\n`;
}

export function libraryFiles(input: NewLibraryInput): NewLibraryFiles {
  const root = normalizePath(input.root);
  const varName = normalizeLibraryVarName(input.kind, input.varName);
  let parent: string;
  if (input.kind === "util") {
    parent = `${root}/developerTools/bmlLibrary`;
  } else {
    if (input.process === undefined || input.process === "") throw new Error("A commerce library needs a process.");
    parent = `${root}/commerceAndDocuments/processDefinition/${input.process}/${input.level ?? "transaction"}/libraries`;
  }
  const dir = `${parent}/${varName}`;
  const description = input.description?.trim() ?? "";
  return {
    dir,
    codePath: `${dir}/${varName}.bml`,
    metaPath: `${dir}/${varName}-meta.json`,
    codeText: libraryHeaderComment(input),
    metaText: serializeMeta(createMetaTemplate(input.kind, varName, input.displayName, description)),
  };
}

/** Commerce processes that already have scripts in the environment, sorted. */
export function commerceProcesses(index: WorkspaceIndex, root: string): string[] {
  const processes = new Set<string>();
  for (const entry of index.entries(root)) {
    if (entry.location.process !== null) processes.add(entry.location.process);
  }
  return [...processes].sort();
}
