// Puts scripts that CPQ sent on this computer without losing work of the user (ADR 0014). What happens to each script is decided
// in src/shared/update-decision.ts. Every command that writes a CPQ version over a script goes through this module.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as vscode from "vscode";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";
import { sameText } from "../shared/latest-library.ts";
import type { LibraryText } from "../shared/latest-library.ts";
import { normalizePath } from "../shared/pathing.ts";
import { processOfPath } from "../shared/selected-processes.ts";
import { updateDecision, withMetaOf } from "../shared/update-decision.ts";
import type { UpdateDecision } from "../shared/update-decision.ts";
import type { ZipFileEntry } from "../shared/zip.ts";
import { whilePublishing } from "./commands/validate.ts";
import { log, metaPathOf, replaceTextFile } from "./files.ts";
import { metadataSynced } from "./metadata-sync.ts";
import type { ScriptVersions } from "./script-versions.ts";
import type { ValidationTracker } from "./validation-tracker.ts";

export interface ApplyDeps {
  tracker: ValidationTracker;
  versions: ScriptVersions;
}

export interface NewFile {
  path: string;
  data: Uint8Array;
}

const keyOf = (path: string): string => normalizePath(path).toLowerCase();
const openDocument = (path: string): vscode.TextDocument | undefined =>
  vscode.workspace.textDocuments.find((doc) => doc.uri.scheme === "file" && keyOf(doc.uri.fsPath) === keyOf(path));

/** Null only when there is no file. A file that cannot be read is an error: taken as missing, it would be replaced. */
async function diskBytes(path: string): Promise<Uint8Array | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Unsaved typing counts. Without it the disk counts, because VS Code notices a change of another program only later. */
async function currentText(path: string): Promise<string | null> {
  const open = openDocument(path);
  if (open?.isDirty === true) return open.getText();
  const data = await diskBytes(path);
  return data === null ? null : new TextDecoder().decode(data);
}

/** The script as the user has it now, or null when it does not exist. */
export async function localScript(codePath: string): Promise<LibraryText | null> {
  if (openDocument(codePath) !== undefined) await metadataSynced(codePath);
  const bml = await currentText(codePath);
  return bml === null ? null : { bml, meta: await currentText(metaPathOf(codePath)) };
}

/** Gives open files their new text, because VS Code notices a change on disk only later, and never while there is unsaved typing. */
async function replaceInEditors(files: readonly NewFile[]): Promise<void> {
  for (const { path, data } of files) {
    const text = new TextDecoder().decode(data);
    const open = openDocument(path);
    if (open === undefined || (!open.isDirty && sameText(open.getText(), text))) continue;
    await replaceTextFile(open.uri.fsPath, text);
    if (open.isDirty) throw new Error(`Could not save ${path}. Save or close it, then try again.`);
  }
}

async function writeFiles(files: readonly NewFile[]): Promise<void> {
  for (const { path, data } of files) {
    const uri = vscode.Uri.file(path);
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
    await vscode.workspace.fs.writeFile(uri, data);
  }
}

/** Replaces the files of one script. Back up first what the user would miss. */
export async function writeScriptFiles(codePath: string, files: readonly NewFile[]): Promise<void> {
  if (!files.some(({ path }) => openDocument(path) !== undefined)) return writeFiles(files);
  await whilePublishing(codePath, async () => {
    await replaceInEditors(files);
    // Saving the script can update its Meta file, on disk and in the editor. That must not be what stays.
    await metadataSynced(codePath);
    await replaceInEditors(files);
    await writeFiles(files);
  });
}

export function writeScriptText(codePath: string, { bml, meta }: LibraryText): Promise<void> {
  const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
  return writeScriptFiles(codePath, [{ path: codePath, data: encode(bml) }, ...(meta === null ? [] : [{ path: metaPathOf(codePath), data: encode(meta) }])]);
}

export type AppliedAs = UpdateDecision | "created";

export interface Applied {
  as: AppliedAs;
  /** What CPQ is now known to have; null when nothing new is known. */
  known: LibraryText | null;
}

/** Compares one script with what CPQ sent, and writes `files` only when no work of the user is lost. The caller records `known`. */
export async function applyCpqVersion(codePath: string, sent: LibraryText, files: readonly NewFile[], { tracker, versions }: ApplyDeps): Promise<Applied> {
  const local = await localScript(codePath);
  if (local === null) {
    await writeScriptFiles(codePath, files);
    await versions.setFetched(codePath, sent);
    await versions.clearConflict(codePath);
    return { as: "created", known: sent };
  }
  const cpq = withMetaOf(sent, local);
  // A Meta file that the user does not have is no change of the user.
  const mine = { bml: local.bml, meta: local.meta ?? sent.meta };
  const decision = updateDecision({ fetched: versions.fetched(codePath), local: mine, cpq: sent, isKnownUnchanged: tracker.isKnownOnCpq(codePath, local) });
  const as = decision === "same" && mine.meta !== local.meta ? "update" : decision;
  if (as === "conflict") {
    // The fetched version stays as it is: moved forward, the next comparison would find no conflict.
    await versions.setConflict(codePath, cpq);
    return { as, known: cpq };
  }
  if (as === "update") await writeScriptFiles(codePath, files);
  if (as !== "keep") await versions.setFetched(codePath, as === "same" ? local : cpq);
  await versions.clearConflict(codePath);
  return { as, known: as === "keep" ? null : as === "same" ? local : cpq };
}

export interface DownloadSummary {
  created: number;
  updated: number;
  kept: number;
  same: number;
  conflicts: number;
  /** Scripts that CPQ no longer has. */
  deleted: number;
  /** Paths of scripts that could not be written; they are as they were. */
  failed: string[];
}

/** A file that is no script and no Meta file of one. The extension cannot edit it, so CPQ's version wins; the old one is backed up. */
async function applyOtherFile({ path, data }: NewFile, versions: ScriptVersions, output: vscode.OutputChannel): Promise<void> {
  const old = await diskBytes(path);
  if (old !== null) {
    if (Buffer.compare(old, data) === 0) return;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(old);
    } catch {
      log(output, `Kept ${path}: it differs from CPQ and is not text, so it cannot be backed up`);
      return;
    }
    await versions.backUp(path, { bml: text, meta: null });
  }
  await writeFiles([{ path, data }]);
}

/** How many scripts are compared and written at the same time. */
const AT_ONCE = 12;

/** Puts a download of a whole environment in its folder. `missing`: selected processes that the download has no code for. */
export async function applyDownload(
  root: string,
  entries: readonly ZipFileEntry[],
  { envName, missing, output, ...deps }: ApplyDeps & { envName: string; missing: readonly string[]; output: vscode.OutputChannel },
): Promise<DownloadSummary> {
  const { tracker, versions } = deps;
  const summary: DownloadSummary = { created: 0, updated: 0, kept: 0, same: 0, conflicts: 0, deleted: 0, failed: [] };
  const files = new Map(entries.map((entry) => [keyOf(join(root, ...entry.path.split("/"))), { path: join(root, ...entry.path.split("/")), data: entry.data }]));
  const scripts = [...files.values()].filter(({ path }) => isBmlPath(path));
  const inDownload = new Set(scripts.map(({ path }) => keyOf(path)));
  // Before the records change: afterwards a script that CPQ deleted looks like a new one.
  const gone = tracker.scriptsFromCpq(root).filter((path) => !inDownload.has(keyOf(path)) && !missing.some((process) => process.toLowerCase() === processOfPath(path)?.toLowerCase()));

  const records: { bmlPath: string; text: LibraryText | null }[] = [];
  const applyOne = async (code: NewFile): Promise<void> => {
    const meta = files.get(keyOf(metaPathOf(code.path)));
    const text = (file: NewFile): string => new TextDecoder().decode(file.data);
    try {
      const { as, known } = await applyCpqVersion(code.path, { bml: text(code), meta: meta === undefined ? null : text(meta) }, meta === undefined ? [code] : [code, meta], deps);
      const counter = ({ created: "created", update: "updated", keep: "kept", same: "same", conflict: "conflicts" } as const)[as];
      summary[counter]++;
      records.push({ bmlPath: code.path, text: known });
    } catch (error) {
      log(output, `Could not update ${code.path}`, error);
      summary.failed.push(code.path);
      records.push({ bmlPath: code.path, text: null });
    }
  };
  for (let i = 0; i < scripts.length; i += AT_ONCE) await Promise.all(scripts.slice(i, i + AT_ONCE).map(applyOne));

  const isPartOfScript = (path: string): boolean => isBmlPath(path) || (isMetaPath(path) && inDownload.has(keyOf(path).replace(/-meta\.json$/, ".bml")));
  for (const file of files.values()) if (!isPartOfScript(file.path)) await applyOtherFile(file, versions, output);

  for (const path of gone) {
    if (!existsSync(path)) continue;
    await versions.setConflict(vscode.Uri.file(path).fsPath, null);
    summary.deleted++;
  }
  await tracker.recordDownloadedBatch(root, records, envName);
  return summary;
}
