// Finds the Analyze Code / Download metadata files for the `#bmlMetadata` AI tool. Agents guessed paths such as
// `**/metadata/common-variables.md` and missed `metadata/<process>/common-variables.md`, then told the user to run
// Analyze Code although the file existed. This returns the exact paths instead.

import { setupStepTitle } from "./environment-setup.ts";
import { isSameProcess } from "./selected-processes.ts";

export const METADATA_GLOB = "**/metadata/**/{common-variables.md,attributes.json,system-attributes.json,system-attributes.md,dataTables.json,library-directory.md}";

export interface EnvironmentMetadata {
  environment: string;
  libraryDirectory?: string;
  dataTables?: string;
  systemAttributes?: string;
  systemAttributesJson?: string;
  processes: Record<string, { commonVariables?: string; attributes?: string }>;
}

/** Names of the saved selected processes of an environment folder; empty when none were saved. */
export type SelectedNames = (environmentFolder: string) => readonly string[];

const slash = (path: string): string => path.replace(/\\/g, "/");

/** The process folder of a script under `commerceAndDocuments/processDefinition/<process>/`, if any. */
export function processOfScript(filePath: string): string | undefined {
  return /\/processDefinition\/([^/]+)\//i.exec(slash(filePath))?.[1];
}

/**
 * The one commerce process a lookup may read, or a message for the agent. Attributes of several processes are never
 * combined: the same name can mean something else, or not exist, in another process.
 */
export function chooseProcess(processes: readonly string[], filePath: string | undefined, requested: string | undefined): { process: string } | { message: string } {
  const list = processes.join(", ") || "none found";
  const ofFile = filePath === undefined ? undefined : processOfScript(filePath);
  if (ofFile !== undefined && requested !== undefined && !isSameProcess(ofFile, requested)) {
    return { message: `The script belongs to process ${ofFile}, so it cannot use names of ${requested}. Call the tool again without process.` };
  }
  const wanted = ofFile ?? requested;
  if (wanted !== undefined) {
    const match = processes.find((p) => isSameProcess(p, wanted));
    if (match !== undefined || ofFile !== undefined) return { process: match ?? wanted };
    return { message: `There is no metadata for a selected process ${wanted}. Processes: ${list}.` };
  }
  if (processes.length === 1) return { process: processes[0] };
  return { message: `Commerce processes in this environment: ${list}. Never combine them: ask the user which one the script is for, then pass process (or filePath, a script under processDefinition/<process>/).` };
}

/**
 * Groups metadata file paths by environment folder (the part before `/metadata/`) and process.
 * With `forFile`, keeps only the environment that contains that file and names the file's process.
 */
export function metadataReport(paths: readonly string[], forFile?: string, selectedNames?: SelectedNames): string {
  const target = forFile === undefined || forFile.trim() === "" ? undefined : forFile;
  const scoped = groupMetadata(paths, target, selectedNames);
  const all = target === undefined ? scoped : groupMetadata(paths, undefined, selectedNames);
  // A path outside every environment is the agent's mistake, not missing metadata: show every environment instead.
  const scriptProcess = forFile === undefined ? undefined : processOfScript(forFile);
  // A script uses only its own process, so the files of the others are left out.
  const found = (scoped.length > 0 ? scoped : all).map((env) =>
    scriptProcess === undefined ? env : { ...env, processes: Object.fromEntries(Object.entries(env.processes).filter(([name]) => isSameProcess(name, scriptProcess))) },
  );
  const notes: string[] = [];
  if (found.length === 0) {
    notes.push("No metadata files found in the workspace. Ask the user to run BML: Download Environment Code, then BML: Analyze Code.");
  } else {
    if (scoped.length === 0) notes.push(`${target} is not inside any downloaded environment. These are all environments in the workspace; pass the path of a .bml script inside one of them.`);
    for (const env of found) {
      const names = Object.keys(env.processes);
      if (names.length > 1) notes.push(`${env.environment} has several commerce processes (${names.join(", ")}). Use the files of one process only and never combine them. If it is not clear which one the script is for, ask the user.`);
      for (const [process, files] of Object.entries(env.processes)) {
        if (files.commonVariables === undefined) notes.push(`${env.environment}: no common-variables.md for process ${process}. Ask the user to run BML: Analyze Code.`);
      }
      if (env.systemAttributesJson === undefined && Object.keys(env.processes).length > 0) notes.push(`${env.environment}: no system-attributes.json. Ask the user to run ${setupStepTitle("fetchSystemAttributes")} in BML: Manage Customer Environments.`);
    }
  }
  return JSON.stringify({ forFile: forFile || undefined, process: scriptProcess, environments: found, notes }, null, 2);
}

/**
 * Groups metadata paths by environment and process; with `forFile`, only the environment containing it.
 * A selected process without files is listed too, so that nobody takes the only one with files for the only process.
 */
export function groupMetadata(paths: readonly string[], forFile?: string, selectedNames: SelectedNames = () => []): EnvironmentMetadata[] {
  const environments = new Map<string, EnvironmentMetadata>();
  for (const raw of paths) {
    const path = slash(raw);
    const match = /^(.*)\/metadata\/(?:([^/]+)\/)?([^/]+)$/i.exec(path);
    if (match === null) continue;
    const [, root, process, name] = match;
    const env = environments.get(root) ?? { environment: root, processes: {} };
    environments.set(root, env);
    const lower = name.toLowerCase();
    if (process === undefined) {
      if (lower === "library-directory.md") env.libraryDirectory = path;
      else if (lower === "datatables.json") env.dataTables = path;
      else if (lower === "system-attributes.md") env.systemAttributes = path;
      else if (lower === "system-attributes.json") env.systemAttributesJson = path;
      continue;
    }
    const entry = (env.processes[process] ??= {});
    if (lower === "common-variables.md") entry.commonVariables = path;
    else if (lower === "attributes.json") entry.attributes = path;
  }

  for (const env of environments.values()) {
    for (const name of selectedNames(env.environment)) if (!Object.keys(env.processes).some((p) => isSameProcess(p, name))) env.processes[name] = {};
  }

  const found = [...environments.values()];
  const target = forFile === undefined || forFile.trim() === "" ? undefined : slash(forFile).replace(/\/+$/, "").toLowerCase();
  if (target === undefined) return found;
  // The path may be a file or folder inside an environment, the environment folder itself, or a folder above
  // environments (the workspace root, a customer folder). Agents pass all three.
  return found.filter((env) => {
    const root = env.environment.toLowerCase();
    return target === root || target.startsWith(`${root}/`) || root.startsWith(`${target}/`);
  });
}
