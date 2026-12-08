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

export function validateVariableName(name: string): string | null {
  if (name === "") return "A variable name is required.";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return "Use letters, digits and underscores, starting with a letter or underscore.";
  if (isReserved(name) || name.toLowerCase() === "util" || name.toLowerCase() === "commerce") return `'${name}' is a reserved word.`;
  return null;
}

export function libraryFiles(input: NewLibraryInput): NewLibraryFiles {
  const root = normalizePath(input.root);
  let parent: string;
  if (input.kind === "util") {
    parent = `${root}/developerTools/bmlLibrary`;
  } else {
    if (input.process === undefined || input.process === "") throw new Error("A commerce library needs a process.");
    parent = `${root}/commerceAndDocuments/processDefinition/${input.process}/${input.level ?? "transaction"}/libraries`;
  }
  const dir = `${parent}/${input.varName}`;
  return {
    dir,
    codePath: `${dir}/${input.varName}.bml`,
    metaPath: `${dir}/${input.varName}-meta.json`,
    codeText: "",
    metaText: serializeMeta(createMetaTemplate(input.kind, input.varName, input.displayName)),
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
