// Loads what the metadata form and commands need about a script: the process's attributes.json and the callable libraries.

import { join } from "node:path";
import * as vscode from "vscode";
import { knownCommerceAttributesFrom } from "../shared/attribute-lists.ts";
import type { AttributeListName, KnownCommerceAttributes } from "../shared/attribute-lists.ts";
import { attributeRows, LEVEL_LISTS } from "../shared/attribute-notes.ts";
import type { AttributeRow } from "../shared/attribute-notes.ts";
import type { ProcessAttributesFile } from "../shared/attributes.ts";
import { availableLibraries } from "../shared/meta-panel-model.ts";
import { parseMeta } from "../shared/meta.ts";
import { classifyScriptFile, environmentRoot } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import { parseSystemAttributesJson, SYSTEM_ATTRIBUTES_JSON } from "../shared/system-attributes.ts";
import type { SystemAttribute } from "../shared/system-attributes.ts";
import { isProcessSelected } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { loadAttributeNotes } from "./attribute-notes-store.ts";
import type { LoadedNotes } from "./attribute-notes-store.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { log, metaPathOf, readTextFile } from "./files.ts";

/** All Code and the Open Workspace have no CPQ folder above their scripts. */
const rootOf = (path: string): string => workspaceScriptOf(path)?.root ?? environmentRoot(path, new Set());

function metadataDirOf(bmlPath: string): string {
  return join(rootOf(bmlPath), "metadata");
}

async function readSystemAttributes(metadataDir: string): Promise<SystemAttribute[] | null> {
  return parseSystemAttributesJson(await readTextFile(join(metadataDir, SYSTEM_ATTRIBUTES_JSON)));
}

/** Set when the extension starts; attributes of a process that is not selected are never used (ADR 0011). */
let selectedProcessesOf: (path: string) => SelectedProcesses = () => null;
export function useSelectedProcesses(selectedOf: (path: string) => SelectedProcesses): void {
  selectedProcessesOf = selectedOf;
}

export async function loadKnownCommerceAttributes(
  bmlPath: string,
  processVarName: string | null,
  output: vscode.OutputChannel,
): Promise<KnownCommerceAttributes | undefined> {
  if (processVarName === null || !isProcessSelected(processVarName, selectedProcessesOf(bmlPath))) return undefined;
  const metadataDir = metadataDirOf(bmlPath);
  const attributesPath = join(metadataDir, processVarName, "attributes.json");
  const raw = await readTextFile(attributesPath);
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<ProcessAttributesFile>;
    if (!Array.isArray(parsed.transaction) || !Array.isArray(parsed.transactionLine)) return undefined;
    const system = await readSystemAttributes(metadataDir);
    return knownCommerceAttributesFrom({ transactionVarName: parsed.transactionVarName, transaction: parsed.transaction, transactionLine: parsed.transactionLine }, system);
  } catch (error) {
    log(output, `Could not parse ${attributesPath}`, error);
    return undefined;
  }
}

/** The names of the environment's fetched system attributes; empty until they are fetched. */
export async function loadSystemNames(codePath: string): Promise<string[]> {
  return ((await readSystemAttributes(metadataDirOf(codePath))) ?? []).map((a) => a.variableName);
}

/** The attributes of the script's process and the system attributes, as the Attributes panel orders and marks them. */
export async function loadAttributeRows(target: ScriptTarget, selected: SelectedProcesses, output: vscode.OutputChannel): Promise<Partial<Record<AttributeListName, readonly AttributeRow[]>>> {
  const envRoot = rootOf(target.codePath);
  // Each file on its own, so one that cannot be read does not bring back the Wrong attributes of the other.
  const load = async (process: string | null): Promise<LoadedNotes | null> => {
    try {
      return await loadAttributeNotes({ envRoot, process, selected });
    } catch (error) {
      log(output, "Could not read the attribute notes; these attributes are listed A-Z, also Wrong ones", error);
      return null;
    }
  };
  const loaded = await Promise.all((target.process === null ? [null] : [target.process, null]).map(load));
  return Object.fromEntries(loaded.flatMap((one) => (one === null ? [] : one.lists.map((list) => [LEVEL_LISTS[list.level], attributeRows(list, one.notes)]))));
}

function libraryFiles(target: ScriptTarget): Thenable<vscode.Uri[]> {
  const commerce = target.kind === "commerce" && target.process !== null ? `,commerceAndDocuments/processDefinition/${target.process}/**/*.bml` : "";
  return vscode.workspace.findFiles(new vscode.RelativePattern(vscode.Uri.file(rootOf(target.codePath)), `{developerTools/bmlLibrary/*/*.bml${commerce}}`));
}

/** The names of the parameters of a library, for a call to it; empty when it is not downloaded or takes none. */
export async function loadParameters(target: ScriptTarget, library: string): Promise<string[]> {
  const file = (await libraryFiles(target)).find(({ fsPath }) => {
    const found = classifyScriptFile(fsPath);
    return found?.file === "code" && `${found.location.kind}.${found.location.varName}` === library;
  });
  if (file === undefined) return [];
  return (parseMeta((await readTextFile(metaPathOf(file.fsPath))) ?? "").meta?.parameters ?? []).map((p) => p.name);
}

/** Libraries in the target's environment that it may call, as `util.x` / `commerce.y`. */
export async function loadLibraries(target: ScriptTarget): Promise<string[]> {
  const files = await libraryFiles(target);
  return availableLibraries(
    files.map((uri) => uri.fsPath),
    { kind: target.kind, process: target.process, self: `${target.kind}.${target.varName}` },
  );
}
