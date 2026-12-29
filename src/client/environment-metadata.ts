// The metadata that the setup steps save in the folder of an environment: where each file is, whether it can be used,
// and how it is changed. A file that cannot be read as what it should be is damaged: it counts as not available.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as vscode from "vscode";
import type { ProcessAttributesFile } from "../shared/attributes.ts";
import { attributeMetadataStatus } from "../shared/attributes-explorer.ts";
import type { AttributeMetadataStatus } from "../shared/attributes-explorer.ts";
import type { DataTablesFile } from "../shared/data-tables.ts";
import { dataTablesMetadataStatus } from "../shared/data-tables-explorer.ts";
import type { DataTablesMetadataStatus } from "../shared/data-tables-explorer.ts";
import { environmentFolderName } from "../shared/environments.ts";
import { parseSystemAttributesJson, serializeSystemAttributes, SYSTEM_ATTRIBUTES_JSON } from "../shared/system-attributes.ts";
import type { SystemAttribute } from "../shared/system-attributes.ts";
import { log, writeTextFile } from "./files.ts";

const tablesPath = (envRoot: string): string => join(envRoot, "metadata", "dataTables.json");
const attributesPath = (envRoot: string, process: string): string => join(envRoot, "metadata", environmentFolderName(process), "attributes.json");
const systemPath = (envRoot: string): string => join(envRoot, "metadata", SYSTEM_ATTRIBUTES_JSON);

/** Null when the file is missing. One that cannot be read gives an empty text, which every parser calls damaged. */
function readSaved(path: string, output: vscode.OutputChannel | undefined): string | null {
  if (!existsSync(path)) return null;
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (output !== undefined) log(output, `Could not read ${path}`, error);
    return "";
  }
}

const asJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function savedTables(envRoot: string, output?: vscode.OutputChannel): DataTablesMetadataStatus {
  return dataTablesMetadataStatus(readSaved(tablesPath(envRoot), output));
}

/** The attributes of one commerce process. */
export function savedAttributes(envRoot: string, process: string, output?: vscode.OutputChannel): AttributeMetadataStatus {
  return attributeMetadataStatus(readSaved(attributesPath(envRoot, process), output));
}

/** Null when they are missing, damaged or empty: all three mean that they have to be fetched. */
export function savedSystemAttributes(envRoot: string, output?: vscode.OutputChannel): SystemAttribute[] | null {
  return parseSystemAttributesJson(readSaved(systemPath(envRoot), output));
}

/** True when there is a file, but it cannot be used. */
export function isSystemAttributesDamaged(envRoot: string): boolean {
  return existsSync(systemPath(envRoot)) && savedSystemAttributes(envRoot) === null;
}

export async function saveAttributes(envRoot: string, file: ProcessAttributesFile): Promise<void> {
  await writeTextFile(attributesPath(envRoot, file.processVarName), asJson(file));
}

export async function saveSystemAttributes(envRoot: string, attributes: readonly SystemAttribute[]): Promise<void> {
  await writeTextFile(systemPath(envRoot), serializeSystemAttributes(attributes));
}

/** The last change of each file that was started. */
const changes = new Map<string, Promise<unknown>>();

/**
 * Changes the saved data tables. `change` gets what is on disk at that moment, or null when there is nothing usable, and
 * returns null to change nothing. One change runs at a time, so none is lost. Returns what is saved afterwards.
 */
export function updateSavedTables(
  envRoot: string,
  output: vscode.OutputChannel,
  change: (saved: DataTablesFile | null) => DataTablesFile | null,
): Promise<DataTablesFile | null> {
  const path = tablesPath(envRoot);
  const run = async (): Promise<DataTablesFile | null> => {
    const status = savedTables(envRoot, output);
    const saved = status.status === "ok" ? status.file : null;
    const next = change(saved);
    if (next === null) return saved;
    await writeTextFile(path, asJson(next));
    return next;
  };
  const result = (changes.get(path) ?? Promise.resolve()).then(run, run);
  changes.set(path, result);
  return result;
}
