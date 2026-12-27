// Feeds the workspace index from disk. Open (unsaved) editors are applied separately by the server.

import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ATTRIBUTE_NOTES_JSON } from "../shared/attribute-notes.ts";
import { ENV_MARKER, parseMarker } from "../shared/environments.ts";
import type { Customer, EnvironmentMarker } from "../shared/environments.ts";
import { normalizePath, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import { RULES_FILE, parseRulesFile } from "../shared/suppressions.ts";
import { SYSTEM_ATTRIBUTES_JSON } from "../shared/system-attributes.ts";
import { environmentsByRoot, selectionsByRoot } from "../shared/selected-processes.ts";
import type { WorkspaceIndex } from "../shared/workspace-index.ts";
import { ALL_CODE_INDEX_FILE } from "../shared/all-code.ts";
import { CONFIG_ATTRIBUTES_JSON, CONFIG_ATTRIBUTE_USES_JSON } from "../shared/config-attributes.ts";
import { CHOSEN_TYPES_FILE } from "../shared/script-types.ts";
import { isOriginPath } from "../shared/open-workspace.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";

const SKIP_DIRECTORIES = new Set(["node_modules", ".git"]);
export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_FILES = 50_000;

export interface WorkspaceLoaderOptions {
  maxFileBytes?: number;
  maxFiles?: number;
}

function isRelevant(name: string): boolean {
  return isBmlPath(name) || isMetaPath(name) || name === ENV_MARKER || name === "attributes.json" || name === SYSTEM_ATTRIBUTES_JSON || name === ATTRIBUTE_NOTES_JSON || name === "dataTables.json" || name === CONFIG_ATTRIBUTES_JSON || name === CONFIG_ATTRIBUTE_USES_JSON || name === RULES_FILE || name === ALL_CODE_INDEX_FILE || name === CHOSEN_TYPES_FILE;
}

function walk(dir: string, found: string[], maxFiles: number, onError: (path: string, error: unknown) => void): void {
  if (found.length >= maxFiles) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    onError(dir, error);
    return;
  }
  for (const entry of entries) {
    if (found.length >= maxFiles) {
      onError(dir, new Error(`Workspace scan reached maximum file limit (${maxFiles}); remaining files skipped.`));
      return;
    }
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) walk(join(dir, entry.name), found, maxFiles, onError);
    } else if (entry.isFile() && (isRelevant(entry.name) || isOriginPath(join(dir, entry.name)))) {
      found.push(join(dir, entry.name));
    }
  }
}

export class WorkspaceLoader {
  private readonly index: WorkspaceIndex;
  private readonly markers = new Map<string, EnvironmentMarker | null>();
  private folders: readonly string[] = [];
  private customers: readonly Customer[] = [];
  private readonly onError: (path: string, error: unknown) => void;
  private readonly maxFileBytes: number;
  private readonly maxFiles: number;

  constructor(
    index: WorkspaceIndex,
    onError: (path: string, error: unknown) => void = defaultOnError,
    options: WorkspaceLoaderOptions = {},
  ) {
    this.index = index;
    this.onError = onError;
    this.maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    this.maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  }

  /** Loads every relevant file below the given folders. */
  scan(folders: readonly string[]): void {
    this.folders = folders;
    const files: string[] = [];
    for (const folder of folders) walk(folder, files, this.maxFiles, this.onError);
    for (const file of files) this.load(file);
    for (const folder of folders) this.loadMarkerAbove(folder);
    this.publishMarkers();
  }

  /** When a folder inside an environment is opened, the environment's marker is above it. The nearest one counts, as in the client. */
  private loadMarkerAbove(folder: string): void {
    for (let dir = dirname(folder); dirname(dir) !== dir; dir = dirname(dir)) {
      const marker = join(dir, ENV_MARKER);
      if (existsSync(marker)) return this.load(marker);
    }
  }

  /** Re-reads files after they changed on disk, or removes them if they are gone. Pass a batch in one call: publishing goes over every script. */
  reload(...paths: string[]): void {
    for (const path of paths) this.load(path);
    this.publishMarkers();
  }

  /** The configured customers: their selected processes decide which code and metadata the index returns. */
  setCustomers(customers: readonly Customer[]): void {
    this.customers = customers;
    this.publishMarkers();
  }

  private load(path: string): void {
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        if (path.endsWith(ENV_MARKER)) this.markers.delete(normalizePath(dirname(path)));
        else this.index.removeFile(path);
      } else {
        this.onError(path, error);
      }
      return;
    }
    // The Open Workspace folder is watched too, because deleting it is one event.
    if (stat.isDirectory() && `${normalizePath(path)}/`.toLowerCase().includes(`/${OPEN_WORKSPACE_FOLDER}/`)) return;
    if (!stat.isFile()) {
      if (path.endsWith(ENV_MARKER)) this.markers.delete(normalizePath(dirname(path)));
      else this.index.removeFile(path);
      this.onError(path, new Error("Skipping non-regular file (symlink, FIFO, or device)."));
      return;
    }
    if (path.endsWith(ENV_MARKER)) {
      this.markers.set(normalizePath(dirname(path)), this.readMarker(path, stat.size));
      return;
    }
    const limit = path.endsWith(CONFIG_ATTRIBUTES_JSON) ? this.maxFileBytes * 5 : this.maxFileBytes;
    if (stat.size > limit) {
      this.index.removeFile(path);
      this.onError(path, new Error(`Skipping file exceeding maximum size (${limit} bytes).`));
      return;
    }
    try {
      const text = readFileSync(path, "utf8");
      this.index.upsertFile(path, text);
      if (path.endsWith(RULES_FILE) && parseRulesFile(text) === null) this.onError(path, new Error(`not a valid ${RULES_FILE}; it is ignored`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") this.index.removeFile(path);
      else this.onError(path, error);
    }
  }

  private readMarker(path: string, size: number): EnvironmentMarker | null {
    if (size > this.maxFileBytes) return null;
    try {
      return parseMarker(readFileSync(path, "utf8"));
    } catch (error) {
      this.onError(path, error);
      return null;
    }
  }

  private publishMarkers(): void {
    this.index.setMarkerDirs(this.markers.keys());
    const folders = [this.index.roots(), this.markers, this.folders, this.customers] as const;
    this.index.setSelections(selectionsByRoot(...folders));
    this.index.setEnvironments(environmentsByRoot(...folders));
  }
}

function defaultOnError(path: string, error: unknown): void {
  console.error(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
}
