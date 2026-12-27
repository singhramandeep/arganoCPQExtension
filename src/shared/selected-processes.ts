// Which commerce processes of an Environment are selected in Manage Customer Environments (ADR 0011).
// The code and metadata of every other process are never used. All parts of the extension ask this module.

import { detectEnvironment, environmentFolderName } from "./environments.ts";
import type { Customer, Environment, EnvironmentMarker } from "./environments.ts";
import { DOCUMENT_FOLDER, normalizePath } from "./pathing.ts";

/** Lower-case folder names of the selected processes; null when none were ever saved, which means "use them all". */
export type SelectedProcesses = ReadonlySet<string> | null;

export const PROCESS_NOT_SELECTED_MESSAGE = "This commerce process is not selected in Manage Customer Environments, so its code and metadata are not used.";
/** The same refusal for an AI tool. */
export const PROCESS_NOT_SELECTED_FOR_AI = `${PROCESS_NOT_SELECTED_MESSAGE} Tell the user, and do not write code for it.`;

const CODE_FOLDER = /(?:^|\/)commerceAndDocuments\/processDefinition\/([^/]+)\//i;
/** Developer documents of a process's scripts; those of Util libraries sit directly in the folder. */
const DEVELOPER_DOCUMENTS = new RegExp(`(?:^|/)${DOCUMENT_FOLDER}/([^/]+)/`, "i");
const METADATA_FOLDER = /(?:^|\/)metadata\/([^/]+)\/(?:attributes\.json|common-variables\.md|attribute-notes\.json)$/i;

const folderKey = (process: string): string => environmentFolderName(process).toLowerCase();

export function selectedProcessesOf(env: Pick<Environment, "commerceProcesses"> | null | undefined): SelectedProcesses {
  const saved = env?.commerceProcesses;
  return saved === undefined || saved.length === 0 ? null : new Set(saved.map((p) => folderKey(p.processVarName)));
}

export function isProcessSelected(process: string, selected: SelectedProcesses): boolean {
  return selected === null || selected.has(folderKey(process));
}

export function isSameProcess(a: string, b: string): boolean {
  return folderKey(a) === folderKey(b);
}

/** The commerce process whose code, metadata or developer document a path is; undefined for anything that belongs to no process. End a folder path with `/`. */
export function processOfPath(path: string): string | undefined {
  const slashed = path.replace(/\\/g, "/");
  return (CODE_FOLDER.exec(slashed) ?? METADATA_FOLDER.exec(slashed) ?? DEVELOPER_DOCUMENTS.exec(slashed))?.[1];
}

export function isInUnselectedProcess(path: string, selected: SelectedProcesses): boolean {
  if (selected === null) return false;
  const process = processOfPath(path);
  return process !== undefined && !isProcessSelected(process, selected);
}

/** Splits a download: the entries to write, the processes left out, and the selected processes the download has no files for. */
export function splitDownload<T extends { path: string }>(entries: readonly T[], env: Pick<Environment, "commerceProcesses">): { kept: T[]; skipped: string[]; missing: string[] } {
  const selected = selectedProcessesOf(env);
  const kept: T[] = [];
  const skipped = new Set<string>();
  const present = new Set<string>();
  for (const entry of entries) {
    const process = processOfPath(entry.path);
    if (process !== undefined) present.add(folderKey(process));
    if (process !== undefined && !isProcessSelected(process, selected)) skipped.add(process);
    else kept.push(entry);
  }
  const missing = (env.commerceProcesses ?? []).map((p) => p.processVarName).filter((name) => !present.has(folderKey(name)));
  return { kept, skipped: [...skipped].sort(), missing };
}

/**
 * The environment in the settings of every known environment folder, keyed by its lower-case path. An environment folder is found by its
 * marker file, else (also when the marker is broken or names an unknown environment) by the
 * `<workspace>/<customer>/<environment>` convention. `EnvironmentService.detect` follows the same order.
 */
export function environmentsByRoot(
  roots: readonly string[],
  markers: ReadonlyMap<string, EnvironmentMarker | null>,
  workspaceFolders: readonly string[],
  customers: readonly Customer[],
): Map<string, Environment> {
  const result = new Map<string, Environment>();
  for (const root of new Set([...roots, ...markers.keys()].map(normalizePath))) {
    const marker = markers.get(root);
    const environment =
      customers.find((c) => c.name === marker?.customer)?.environments.find((e) => e.name === marker?.environment) ??
      detectEnvironment(`${root}/file`, workspaceFolders, customers)?.environment;
    if (environment !== undefined) result.set(root.toLowerCase(), environment);
  }
  return result;
}

/** The selection of every known environment folder; a folder without one is left out. */
export function selectionsByRoot(...folders: Parameters<typeof environmentsByRoot>): Map<string, ReadonlySet<string>> {
  const result = new Map<string, ReadonlySet<string>>();
  for (const [root, environment] of environmentsByRoot(...folders)) {
    const selected = selectedProcessesOf(environment);
    if (selected !== null) result.set(root, selected);
  }
  return result;
}
