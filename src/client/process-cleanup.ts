// After a download: offers to delete the folders of commerce processes that are not selected (ADR 0011).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { ATTRIBUTE_NOTES_JSON } from "../shared/attribute-notes.ts";
import { COMMON_VARIABLES_MD } from "../shared/metadata-files.ts";
import { DOCUMENT_FOLDER } from "../shared/pathing.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { showWarningMessage } from "./dialogs.ts";
import { log } from "./files.ts";

const CODE_PARENT = join("commerceAndDocuments", "processDefinition");

function subfolders(root: string, parent: string): string[] {
  const dir = join(root, parent);
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(parent, e.name)) : [];
}

/** Folders of unselected processes, relative to the environment folder. A `metadata` subfolder counts only when it holds a process's files. */
export function unselectedProcessFolders(root: string, selected: SelectedProcesses): string[] {
  const code = subfolders(root, CODE_PARENT).filter((folder) => isInUnselectedProcess(`${folder}/`, selected));
  const metadata = subfolders(root, "metadata").filter((folder) =>
    ["attributes.json", COMMON_VARIABLES_MD, ATTRIBUTE_NOTES_JSON].some((file) => existsSync(join(root, folder, file)) && isInUnselectedProcess(join(folder, file), selected)),
  );
  const documents = subfolders(root, DOCUMENT_FOLDER).filter((folder) => isInUnselectedProcess(`${folder}/`, selected));
  return [...code, ...metadata, ...documents];
}

/** Names the folders and asks what to do; undefined when the user cancels. */
export async function askAboutUnselected<T extends string>(folders: readonly string[], label: string, answers: readonly T[]): Promise<T | undefined> {
  const detail =
    `${folders.map((f) => f.replace(/\\/g, "/")).join("\n")}\n\n` +
    "They go to the Recycle Bin, with any changes you have not deployed and any User Descriptions, attribute order and marks, or developer document text you typed. If you keep them, they stay on disk but are not used.";
  return showWarningMessage(`Delete the folders of commerce processes that are not selected for ${label}?`, { modal: true, detail }, ...answers);
}

/** Deletes the folders only when the user agrees; `agreed` holds those that were agreed before. They go to the Recycle Bin. */
export async function offerToDeleteUnselected(root: string, label: string, selected: SelectedProcesses, output: vscode.OutputChannel, agreed?: readonly string[]): Promise<void> {
  const unselected = unselectedProcessFolders(root, selected);
  const folders = agreed === undefined ? unselected : unselected.filter((folder) => agreed.includes(folder));
  if (folders.length === 0) return;
  if (agreed === undefined && (await askAboutUnselected(folders, label, ["Delete Folders"])) !== "Delete Folders") return;
  const failed: string[] = [];
  for (const folder of folders) {
    try {
      await vscode.workspace.fs.delete(vscode.Uri.file(join(root, folder)), { recursive: true, useTrash: true });
      log(output, `Moved ${join(root, folder)} to the Recycle Bin: its commerce process is not selected`);
    } catch (error) {
      failed.push(folder);
      log(output, `Could not delete ${join(root, folder)}`, error);
    }
  }
  if (failed.length > 0) void showWarningMessage(`Could not delete ${failed.join(", ")}. Close any open files in it and delete it yourself; it is not used.`);
}
