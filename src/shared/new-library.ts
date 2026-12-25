// Where a new library script goes and what it starts with.

import { isReserved } from "./keywords.ts";
import { libraryHeader } from "./library-header.ts";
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
  /** For the header; the current time when left out. */
  now?: Date;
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

/** What the New Library page holds. `ownVarName`: the user typed the variable name, so it no longer follows the library name. */
export interface NewLibraryForm {
  kind: ScriptKind;
  /** `<customer> / <environment>`; empty when no environment has a folder. */
  environment: string;
  process: string;
  name: string;
  description: string;
  aiDescription: boolean;
  varName: string;
  ownVarName: boolean;
  author: string;
}

export interface NewLibraryProblem {
  field: keyof NewLibraryForm;
  message: string;
}

/** Reads what the page posted. A value that is missing or of the wrong type stays as it was. */
export function readNewLibraryForm(raw: unknown, current: NewLibraryForm): NewLibraryForm {
  if (typeof raw !== "object" || raw === null) return current;
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(raw)) if (key in current && typeof value === typeof next[key]) next[key] = value;
  if (next.kind !== "util" && next.kind !== "commerce") next.kind = current.kind;
  return next as unknown as NewLibraryForm;
}

/** `Calc Line Total` gives `calcLineTotal`, or `calcLineTotal_c` for a Commerce library. */
export function suggestVariableName(kind: ScriptKind, libraryName: string): string {
  const words = libraryName.normalize("NFD").replace(/\p{M}/gu, "").split(/[^A-Za-z0-9]+/).filter((w) => w !== "");
  const joined = words
    .map((word, i) => (i > 0 ? word[0].toUpperCase() + word.slice(1) : word === word.toUpperCase() ? word.toLowerCase() : word[0].toLowerCase() + word.slice(1)))
    .join("")
    .replace(/^\d+/, "");
  return joined === "" ? "" : normalizeLibraryVarName(kind, joined);
}

/** The first thing the user has to correct, in the order of the page. */
export function newLibraryProblem(form: NewLibraryForm): NewLibraryProblem | null {
  if (form.name.trim() === "") return { field: "name", message: "Enter a library name." };
  if (form.description.trim() === "") return { field: "description", message: "Enter a description." };
  const varNameError = validateVariableName(form.varName.trim());
  if (varNameError !== null) return { field: "varName", message: varNameError };
  return form.author.trim() === "" ? { field: "author", message: "Enter your name as the author." } : null;
}

export function normalizeLibraryVarName(kind: ScriptKind, varName: string): string {
  return kind === "commerce" && !varName.endsWith("_c") ? `${varName}_c` : varName;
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
    codeText: libraryHeader({ name: input.displayName, varName, author: input.authorName ?? "", description, now: input.now ?? new Date() }),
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
