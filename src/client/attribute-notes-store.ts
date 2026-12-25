// Reads and writes attribute-notes.json, and writes the Markdown file made from it after each change (ADR 0013).

import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { renderCommonVariablesMarkdown, renderSystemAttributesMarkdown } from "../shared/analyze-code.ts";
import { ATTRIBUTE_NOTES_JSON, attributeRows, importAttributeNotes, parseAttributeNotes, processAttributeLists, serializeAttributeNotes, systemAttributeLists } from "../shared/attribute-notes.ts";
import type { AttributeList, AttributeNotes } from "../shared/attribute-notes.ts";
import { parseProcessAttributesJson } from "../shared/attributes.ts";
import type { ProcessAttributesFile } from "../shared/attributes.ts";
import { environmentFolderName } from "../shared/environments.ts";
import { COMMON_VARIABLES_MD } from "../shared/metadata-files.ts";
import { isProcessSelected } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { parseSystemAttributesJson, SYSTEM_ATTRIBUTES_JSON, SYSTEM_ATTRIBUTES_MD } from "../shared/system-attributes.ts";
import type { SystemAttribute } from "../shared/system-attributes.ts";
import { writeTextFile } from "./files.ts";

/** One set of notes: those of a process, or those of the system attributes when `process` is null. */
export interface NotesScope {
  envRoot: string;
  process: string | null;
  selected: SelectedProcesses;
}

/** The text on disk, not that of an open editor: an editor can still show the text from before our own last write. */
async function readDisk(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const metadataDir = (envRoot: string, process: string | null): string => join(envRoot, "metadata", ...(process === null ? [] : [environmentFolderName(process)]));
const markdownPath = ({ envRoot, process }: NotesScope): string => join(metadataDir(envRoot, process), process === null ? SYSTEM_ATTRIBUTES_MD : COMMON_VARIABLES_MD);

/** The fetched system attributes of an environment folder, or null when they are not fetched. */
export async function loadSystemAttributes(envRoot: string): Promise<SystemAttribute[] | null> {
  return parseSystemAttributesJson(await readDisk(join(metadataDir(envRoot, null), SYSTEM_ATTRIBUTES_JSON)));
}

async function loadProcessFile(envRoot: string, process: string): Promise<ProcessAttributesFile | null> {
  return parseProcessAttributesJson((await readDisk(join(metadataDir(envRoot, process), "attributes.json"))) ?? "");
}

/** Every readable attributes.json of the selected processes. */
async function loadProcessFiles(envRoot: string, selected: SelectedProcesses): Promise<ProcessAttributesFile[]> {
  const dir = metadataDir(envRoot, null);
  if (!existsSync(dir)) return [];
  const folders = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isProcessSelected(entry.name, selected));
  return (await Promise.all(folders.map((folder) => loadProcessFile(envRoot, folder.name)))).filter((file) => file !== null);
}

interface Attributes {
  lists: AttributeList[];
  render: (notes: AttributeNotes) => string;
}

async function loadAttributes({ envRoot, process, selected }: NotesScope): Promise<Attributes | null> {
  const system = await loadSystemAttributes(envRoot);
  if (process === null) {
    if (system === null) return null;
    const lists = systemAttributeLists(system, await loadProcessFiles(envRoot, selected));
    return { lists, render: (notes) => renderSystemAttributesMarkdown(attributeRows(lists[0], notes)) };
  }
  const file = await loadProcessFile(envRoot, process);
  if (file === null) return null;
  const lists = processAttributeLists(file, system);
  return { lists, render: (notes) => renderCommonVariablesMarkdown(file, attributeRows(lists[0], notes), attributeRows(lists[1], notes)) };
}

async function readNotes(scope: NotesScope, lists: readonly AttributeList[]): Promise<AttributeNotes> {
  const path = join(metadataDir(scope.envRoot, scope.process), ATTRIBUTE_NOTES_JSON);
  const text = await readDisk(path);
  if (text === null) return importAttributeNotes((await readDisk(markdownPath(scope))) ?? "", lists);
  const notes = parseAttributeNotes(text);
  if (notes === null) throw new Error(`${path} cannot be read, so nothing was changed. Correct the file, or delete it to start again.`);
  return notes;
}

export interface LoadedNotes {
  lists: AttributeList[];
  notes: AttributeNotes;
}

let queue: Promise<unknown> = Promise.resolve();

/** Null when the attributes are not fetched. Throws when the notes file cannot be read. Waits for changes that are still being saved. */
export async function loadAttributeNotes(scope: NotesScope): Promise<LoadedNotes | null> {
  const saving = queue;
  await saving;
  const attributes = await loadAttributes(scope);
  const loaded = attributes === null ? null : { lists: attributes.lists, notes: await readNotes(scope, attributes.lists) };
  // A change that came in while the files were read makes them old.
  return saving === queue ? loaded : loadAttributeNotes(scope);
}

/** Applies a change to the notes as they are on disk now, one change at a time, and writes both files. */
export function updateAttributeNotes(scope: NotesScope, change: (loaded: LoadedNotes) => AttributeNotes): Promise<LoadedNotes | null> {
  const run = async (): Promise<LoadedNotes | null> => {
    const attributes = await loadAttributes(scope);
    if (attributes === null) return null;
    const { lists, render } = attributes;
    const notes = change({ lists, notes: await readNotes(scope, lists) });
    await writeTextFile(join(metadataDir(scope.envRoot, scope.process), ATTRIBUTE_NOTES_JSON), serializeAttributeNotes(notes));
    await writeTextFile(markdownPath(scope), render(notes));
    return { lists, notes };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
