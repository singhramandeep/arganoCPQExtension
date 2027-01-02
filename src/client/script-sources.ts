// The code of the scripts in an environment folder, one at a time, so that a long search can pause between them.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { isBmlPath } from "../shared/file-kinds.ts";
import { ALL_CODE_FOLDER, normalizePath, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { serverScriptsOf } from "./open-workspace.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git", ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER]);

export interface ScriptSource {
  path: string;
  code: string;
}

/** The text in the open editors, by normalized path. */
export type OpenEditors = ReadonlyMap<string, string>;

export function openEditorMap(): OpenEditors {
  const map = new Map<string, string>();
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.uri.scheme === "file" && isBmlPath(doc.uri.fsPath)) map.set(normalizePath(doc.uri.fsPath), doc.getText());
  }
  return map;
}

const sourceOf = (path: string, openEditors: OpenEditors): ScriptSource => ({ path, code: openEditors.get(normalizePath(path)) ?? readFileSync(path, "utf8") });

/** The downloaded and the Loose scripts below a folder. */
export function* downloadedSources(dir: string, openEditors: OpenEditors, isSkipped: (folder: string) => boolean): Generator<ScriptSource, void> {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (!entry.isDirectory()) {
      if (isBmlPath(entry.name)) yield sourceOf(full, openEditors);
    } else if (!SKIP_DIRS.has(entry.name) && !isSkipped(full)) yield* downloadedSources(full, openEditors, isSkipped);
  }
}

/** The scripts of All Code and the Open Workspace that count besides the download, see `serverScriptsOf`. */
export function* serverSources(root: string, openEditors: OpenEditors, selected: SelectedProcesses): Generator<ScriptSource, void> {
  for (const { path } of serverScriptsOf(root, selected)) yield sourceOf(path, openEditors);
}
