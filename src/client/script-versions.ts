// The versions of scripts that the extension keeps on this computer: what CPQ last sent (the Fetched version), open Conflicts, and
// what the user had before something replaced it. They are customer code, so they lie in VS Code's storage of this workspace and
// never in the workspace itself. This module alone reads and writes them.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as vscode from "vscode";
import type { LibraryText } from "../shared/latest-library.ts";
import { normalizePath, VERSIONS_FOLDER } from "../shared/pathing.ts";

export const BACKUP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StoredVersion extends LibraryText {
  path: string;
  at: string;
}

/** A script that needs a decision of the user. */
export interface OpenConflict {
  path: string;
  at: string;
  /** What CPQ has; null when it no longer has the script. */
  cpq: LibraryText | null;
}

const keyOf = (path: string): string => normalizePath(path).toLowerCase();
const fileKey = (path: string): string => createHash("sha256").update(keyOf(path)).digest("hex").slice(0, 32);

function isText(value: unknown): value is LibraryText {
  const { bml, meta } = (value ?? {}) as Partial<LibraryText>;
  return typeof bml === "string" && (meta === null || typeof meta === "string");
}

/** Undefined for a file that is missing or cannot be read. */
function readJson(file: string): ({ path: string; at: string } & Record<string, unknown>) | undefined {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> | null;
    return typeof value?.path === "string" && typeof value.at === "string" ? { ...value, path: value.path, at: value.at } : undefined;
  } catch {
    return undefined;
  }
}

/** A half-written file must never take the place of a good one. */
async function writeJson(file: string, value: object): Promise<void> {
  const part = `${file}.part`;
  await writeFile(part, JSON.stringify(value));
  await rename(part, file);
}

export class ScriptVersions implements vscode.Disposable {
  private changes = 0;
  private readonly changedAt = new Map<string, number>();
  private readonly emitter = new vscode.EventEmitter<void>();
  /** The open conflicts changed. */
  readonly onDidChange = this.emitter.event;
  private readonly folder: string;
  private readonly open = new Map<string, OpenConflict>();

  /** `storage`: the folder that VS Code gives the extension. */
  constructor(storage: string) {
    this.folder = join(storage, VERSIONS_FOLDER);
    for (const kind of ["fetched", "conflicts", "backups"]) mkdirSync(join(this.folder, kind), { recursive: true });
    for (const name of this.filesOf("conflicts")) {
      const value = readJson(join(this.folder, "conflicts", name));
      if (value !== undefined && (value.cpq === null || isText(value.cpq))) this.open.set(keyOf(value.path), { path: value.path, at: value.at, cpq: value.cpq });
    }
  }

  fetched(path: string): StoredVersion | null {
    const value = readJson(this.file("fetched", path));
    return value !== undefined && isText(value) ? { path: value.path, at: value.at, bml: value.bml, meta: value.meta } : null;
  }

  /** Now, for `changedSince`. Take it before CPQ is asked: an answer can be minutes old when it is used. */
  mark(): number {
    return this.changes;
  }

  /** Whether a Save, another download or the user decided something about this script after `mark`. */
  changedSince(path: string, mark: number): boolean {
    return (this.changedAt.get(keyOf(path)) ?? 0) > mark;
  }

  private noteChange(path: string): void {
    this.changedAt.set(keyOf(path), ++this.changes);
  }

  async setFetched(path: string, { bml, meta }: LibraryText): Promise<void> {
    this.noteChange(path);
    await writeJson(this.file("fetched", path), { path, at: new Date().toISOString(), bml, meta });
  }

  async forgetFetched(path: string): Promise<void> {
    this.noteChange(path);
    await rm(this.file("fetched", path), { force: true });
  }

  conflict(path: string): OpenConflict | undefined {
    return this.open.get(keyOf(path));
  }

  /** The open conflicts of the scripts in this folder, or all of them. Those of a script that is gone are left out. */
  conflicts(folder?: string): OpenConflict[] {
    const start = folder === undefined ? "" : `${keyOf(folder)}/`;
    return [...this.open.values()].filter(({ path }) => keyOf(path).startsWith(start) && existsSync(path)).sort((a, b) => a.path.localeCompare(b.path));
  }

  async setConflict(path: string, cpq: LibraryText | null): Promise<void> {
    const conflict: OpenConflict = { path, at: new Date().toISOString(), cpq: cpq === null ? null : { bml: cpq.bml, meta: cpq.meta } };
    this.noteChange(path);
    // In memory first: Save and Deploy must stop also when the file cannot be written.
    this.open.set(keyOf(path), conflict);
    this.emitter.fire();
    await writeJson(this.file("conflicts", path), conflict);
  }

  async clearConflict(path: string): Promise<void> {
    if (!this.open.has(keyOf(path))) return;
    this.noteChange(path);
    await rm(this.file("conflicts", path), { force: true });
    this.open.delete(keyOf(path));
    this.emitter.fire();
  }

  /** Call it before the user's version is replaced or deleted. It throws when it cannot be stored, and then nothing may be replaced. */
  async backUp(path: string, { bml, meta }: LibraryText): Promise<void> {
    const at = new Date();
    const nameOf = (i: number): string => join(this.folder, "backups", `${fileKey(path)}-${at.getTime()}-${i}.json`);
    let count = 0;
    while (existsSync(nameOf(count))) count++;
    await writeJson(nameOf(count), { path, at: at.toISOString(), bml, meta });
  }

  /** Newest first; of one script, or of all. */
  backups(path?: string): StoredVersion[] {
    return this.filesOf("backups")
      .filter((name) => path === undefined || name.startsWith(fileKey(path)))
      .reverse()
      .flatMap((name) => {
        const value = readJson(join(this.folder, "backups", name));
        return value !== undefined && isText(value) ? [{ path: value.path, at: value.at, bml: value.bml, meta: value.meta }] : [];
      })
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  async deleteOldBackups(now = Date.now()): Promise<void> {
    for (const name of this.filesOf("backups")) {
      if (now - Number(name.split("-")[1]) > BACKUP_DAYS * DAY_MS) await rm(join(this.folder, "backups", name), { force: true });
    }
  }

  /** Forgets the fetched versions and conflicts of a deleted environment folder. Backups stay until they are old. */
  async forgetFolder(folder: string): Promise<void> {
    const start = `${keyOf(folder)}/`;
    for (const name of this.filesOf("fetched")) {
      const file = join(this.folder, "fetched", name);
      const value = readJson(file);
      if (value !== undefined && keyOf(value.path).startsWith(start)) await rm(file, { force: true });
    }
    for (const { path } of [...this.open.values()]) if (keyOf(path).startsWith(start)) await this.clearConflict(path);
  }

  dispose(): void {
    this.emitter.dispose();
  }

  private file(kind: "fetched" | "conflicts", path: string): string {
    return join(this.folder, kind, `${fileKey(path)}.json`);
  }

  private filesOf(kind: string): string[] {
    return readdirSync(join(this.folder, kind)).filter((name) => name.endsWith(".json")).sort();
  }
}
