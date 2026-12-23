// Feeds the workspace index from disk. Open (unsaved) editors are applied separately by the server.

import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ENV_MARKER } from "../shared/environments.ts";
import { normalizePath } from "../shared/pathing.ts";
import { RULES_FILE, parseRuleSettings } from "../shared/suppressions.ts";
import { SYSTEM_ATTRIBUTES_JSON } from "../shared/system-attributes.ts";
import type { WorkspaceIndex } from "../shared/workspace-index.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";

const SKIP_DIRECTORIES = new Set(["node_modules", ".git"]);
export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_FILES = 50_000;

export interface WorkspaceLoaderOptions {
  maxFileBytes?: number;
  maxFiles?: number;
}

function isRelevant(name: string): boolean {
  return isBmlPath(name) || isMetaPath(name) || name === ENV_MARKER || name === "attributes.json" || name === SYSTEM_ATTRIBUTES_JSON || name === "dataTables.json" || name === RULES_FILE;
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
    } else if (entry.isFile() && isRelevant(entry.name)) {
      found.push(join(dir, entry.name));
    }
  }
}

export class WorkspaceLoader {
  private readonly index: WorkspaceIndex;
  private readonly markers = new Set<string>();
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
    const files: string[] = [];
    for (const folder of folders) walk(folder, files, this.maxFiles, this.onError);
    for (const file of files) this.load(file);
    this.publishMarkers();
  }

  /** Re-reads one file after it changed on disk, or removes it if it is gone. */
  reload(path: string): void {
    this.load(path);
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
    if (!stat.isFile()) {
      if (path.endsWith(ENV_MARKER)) this.markers.delete(normalizePath(dirname(path)));
      else this.index.removeFile(path);
      this.onError(path, new Error("Skipping non-regular file (symlink, FIFO, or device)."));
      return;
    }
    if (path.endsWith(ENV_MARKER)) {
      this.markers.add(normalizePath(dirname(path)));
      return;
    }
    if (stat.size > this.maxFileBytes) {
      this.index.removeFile(path);
      this.onError(path, new Error(`Skipping file exceeding maximum size (${this.maxFileBytes} bytes).`));
      return;
    }
    try {
      const text = readFileSync(path, "utf8");
      this.index.upsertFile(path, text);
      if (path.endsWith(RULES_FILE) && parseRuleSettings(text) === null) this.onError(path, new Error(`not a valid ${RULES_FILE}; its rules are ignored`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") this.index.removeFile(path);
      else this.onError(path, error);
    }
  }

  private publishMarkers(): void {
    this.index.setMarkerDirs(this.markers);
  }
}

function defaultOnError(path: string, error: unknown): void {
  console.error(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
}
