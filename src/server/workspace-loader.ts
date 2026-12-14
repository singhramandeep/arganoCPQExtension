// Feeds the workspace index from disk. Open (unsaved) editors are applied separately by the server.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ENV_MARKER } from "../shared/environments.ts";
import { normalizePath } from "../shared/pathing.ts";
import { RULES_FILE, parseRuleSettings } from "../shared/suppressions.ts";
import type { WorkspaceIndex } from "../shared/workspace-index.ts";

const SKIP_DIRECTORIES = new Set(["node_modules", ".git"]);

function isRelevant(name: string): boolean {
  return name.endsWith(".bml") || name.endsWith("-meta.json") || name === ENV_MARKER || name === "attributes.json" || name === "dataTables.json" || name === RULES_FILE;
}

function walk(dir: string, found: string[], onError: (path: string, error: unknown) => void): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    onError(dir, error);
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) walk(join(dir, entry.name), found, onError);
    } else if (isRelevant(entry.name)) found.push(join(dir, entry.name));
  }
}

export class WorkspaceLoader {
  private readonly index: WorkspaceIndex;
  private readonly markers = new Set<string>();
  private readonly onError: (path: string, error: unknown) => void;

  constructor(index: WorkspaceIndex, onError: (path: string, error: unknown) => void = defaultOnError) {
    this.index = index;
    this.onError = onError;
  }

  /** Loads every relevant file below the given folders. */
  scan(folders: readonly string[]): void {
    const files: string[] = [];
    for (const folder of folders) walk(folder, files, this.onError);
    for (const file of files) this.load(file);
    this.publishMarkers();
  }

  /** Re-reads one file after it changed on disk, or removes it if it is gone. */
  reload(path: string): void {
    this.load(path);
    this.publishMarkers();
  }

  private load(path: string): void {
    if (path.endsWith(ENV_MARKER)) {
      const directory = normalizePath(dirname(path));
      if (existsSync(path)) this.markers.add(directory);
      else this.markers.delete(directory);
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
