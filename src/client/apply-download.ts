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
import { isOnCpq, isUnchanged, sameScript, updateDecision, withMetaOf } from "../shared/update-decision.ts";
import type { UpdateDecision } from "../shared/update-decision.ts";
import type { ZipFileEntry } from "../shared/zip.ts";
import { whilePublishing } from "./commands/validate.ts";
import { log, metaPathOf, replaceTextFile } from "./files.ts";
import { metadataSynced } from "./metadata-sync.ts";
import type { ScriptVersions } from "./script-versions.ts";
import { writesAs } from "./script-writes.ts";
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

/** Replaces the files of one script. Back up first what the user would miss. False, and nothing is written, when `mayWrite` says so at the last moment. */
export async function writeScriptFiles(codePath: string, files: readonly NewFile[], mayWrite: () => Promise<boolean> = async () => true): Promise<boolean> {
  return writesAs(codePath, "downloaded", () => replaceScriptFiles(codePath, files, mayWrite));
}

async function replaceScriptFiles(codePath: string, files: readonly NewFile[], mayWrite: () => Promise<boolean>): Promise<boolean> {
  if (!files.some(({ path }) => openDocument(path) !== undefined)) {
    if (!(await mayWrite())) return false;
    await writeFiles(files);
    return true;
  }
  return whilePublishing(codePath, async () => {
    if (!(await mayWrite())) return false;
    await replaceInEditors(files);
    // Saving can format the script, so the text on disk can differ from the one that was sent.
    const asSaved = await currentText(codePath);
    // Saving the script can update its Meta file, on disk and in the editor. That must not be what stays.
    await metadataSynced(codePath);
    // What the user typed since then is a new change, and stays.
    const isTyping = openDocument(codePath)?.isDirty === true || (await currentText(codePath)) !== asSaved;
    const rest = files.filter(({ path }) => (keyOf(path) === keyOf(codePath) ? !isTyping : openDocument(path)?.isDirty !== true));
    await replaceInEditors(rest);
    await writeFiles(rest);
    return true;
  });
}

export async function writeScriptText(codePath: string, { bml, meta }: LibraryText): Promise<void> {
  const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
  await writeScriptFiles(codePath, [{ path: codePath, data: encode(bml) }, ...(meta === null ? [] : [{ path: metaPathOf(codePath), data: encode(meta) }])]);
}

/**
 * A new script with a name that was fetched from CPQ before: CPQ has another script with that name, so the user decides.
 * Without this the next comparison would take the new script for a change of the old one.
 */
export async function noteCreatedScript(codePath: string, versions: ScriptVersions): Promise<void> {
  const old = versions.fetched(codePath);
  const local = old === null ? null : await localScript(codePath);
  if (old === null || local === null || isUnchanged(local, old)) return;
  // An open conflict has a newer version of CPQ than the one last fetched.
  if (versions.conflict(codePath) === undefined) await versions.setConflict(codePath, old);
  await versions.forgetFetched(codePath);
}

/** "outdated": the script was saved, fetched or decided on after CPQ was asked, so this answer is not used. */
export type AppliedAs = UpdateDecision | "created" | "outdated";

export interface Applied {
  as: AppliedAs;
  /** What CPQ is now known to have; null when nothing new is known. */
  known: LibraryText | null;
}

/**
 * Compares one script with what CPQ sent, and writes `files` only when no work of the user is lost. The caller records `known`.
 * `since`: `versions.mark()` from before CPQ was asked.
 */
export async function applyCpqVersion(codePath: string, sent: LibraryText, files: readonly NewFile[], since: number, deps: ApplyDeps): Promise<Applied> {
  const { tracker, versions } = deps;
  const local = await localScript(codePath);
  if (versions.changedSince(codePath, since)) return { as: "outdated", known: null };
  // Between reading and writing the user can type or save. Then everything is compared again.
  const isStillSo = async (): Promise<boolean> => {
    const now = await localScript(codePath);
    return !versions.changedSince(codePath, since) && (now === null || local === null ? now === local : sameScript(now, local));
  };
  if (local === null) {
    if (!(await writeScriptFiles(codePath, files, isStillSo))) return applyCpqVersion(codePath, sent, files, since, deps);
    if (versions.changedSince(codePath, since)) return { as: "outdated", known: null };
    // The conflict first: one that is found while this is stored stays open.
    await versions.clearConflict(codePath);
    await versions.setFetched(codePath, sent);
    return { as: "created", known: sent };
  }
  const cpq = withMetaOf(sent, local);
  // A Meta file that the user does not have is no change of the user.
  const mine = { bml: local.bml, meta: local.meta ?? sent.meta };
  // CPQ did not answer the last Save, but has exactly what was sent: that is the user's own version.
  const own = versions.sent(codePath);
  const isOwn = own !== null && isOnCpq(sent, own);
  const decision = updateDecision({ fetched: isOwn ? own : versions.fetched(codePath), local: mine, cpq: sent, isKnownUnchanged: tracker.isKnownOnCpq(codePath, local) });
  const as = decision === "same" && mine.meta !== local.meta ? "update" : decision;
  if (as === "conflict") {
    // The fetched version stays as it is: moved forward, the next comparison would find no conflict.
    await versions.setConflict(codePath, cpq);
    return { as, known: cpq };
  }
  if (as === "update") {
    if (!(await writeScriptFiles(codePath, files, isStillSo))) return applyCpqVersion(codePath, sent, files, since, deps);
    if (versions.changedSince(codePath, since)) return { as: "outdated", known: null };
  }
  await versions.clearConflict(codePath);
  if (as !== "keep" || isOwn) await versions.setFetched(codePath, as === "same" ? local : cpq);
  return { as, known: as === "keep" && !isOwn ? null : as === "same" ? local : cpq };
}

export interface DownloadSummary {
  created: number;
  updated: number;
  kept: number;
  same: number;
  conflicts: number;
  /** Scripts that CPQ no longer has. */
  deleted: number;
  /** Saved, fetched or decided on while the download ran, so left as they are. */
  outdated: number;
  /** Paths of scripts that could not be written; they are as they were. */
  failed: string[];
}

/** A file that is no script and no Meta file of one. The extension cannot edit it, so CPQ's version wins; the old one is backed up. */
async function applyOtherFile({ path, data }: NewFile, versions: ScriptVersions, output: vscode.OutputChannel): Promise<void> {
  const old = await diskBytes(path);
  if (old !== null) {
    if (Buffer.compare(old, data) === 0) return;
    if (isMetaPath(path)) {
      log(output, `Kept ${path}: the download has this Meta file without its script`);
      return;
    }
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

/** Puts a download of a whole environment in its folder. `missing`: selected processes that the download has no code for. `except`: a script that the caller handles. */
export async function applyDownload(
  root: string,
  entries: readonly ZipFileEntry[],
  { envName, missing, output, since, except, ...deps }: ApplyDeps & { envName: string; missing: readonly string[]; output: vscode.OutputChannel; since: number; except?: string },
): Promise<DownloadSummary> {
  const { tracker, versions } = deps;
  const summary: DownloadSummary = { created: 0, updated: 0, kept: 0, same: 0, conflicts: 0, deleted: 0, outdated: 0, failed: [] };
  const files = new Map(entries.map((entry) => [keyOf(join(root, ...entry.path.split("/"))), { path: join(root, ...entry.path.split("/")), data: entry.data }]));
  const scripts = [...files.values()].filter(({ path }) => isBmlPath(path) && (except === undefined || keyOf(path) !== keyOf(except)));
  const inDownload = new Set([...scripts.map(({ path }) => path), ...(except === undefined ? [] : [except])].map(keyOf));
  // Before the records change: afterwards a script that CPQ deleted looks like a new one.
  const gone = tracker.scriptsFromCpq(root).filter((path) => !inDownload.has(keyOf(path)) && !missing.some((process) => process.toLowerCase() === processOfPath(path)?.toLowerCase()));

  const records: { bmlPath: string; text: LibraryText | null }[] = except === undefined ? [] : [{ bmlPath: except, text: null }];
  const applyOne = async (code: NewFile): Promise<void> => {
    const meta = files.get(keyOf(metaPathOf(code.path)));
    const text = (file: NewFile): string => new TextDecoder().decode(file.data);
    try {
      const { as, known } = await applyCpqVersion(code.path, { bml: text(code), meta: meta === undefined ? null : text(meta) }, meta === undefined ? [code] : [code, meta], since, deps);
      const counter = ({ created: "created", update: "updated", keep: "kept", same: "same", conflict: "conflicts", outdated: "outdated" } as const)[as];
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
    if (versions.changedSince(path, since)) {
      summary.outdated++;
      records.push({ bmlPath: path, text: null });
      continue;
    }
    await versions.setConflict(vscode.Uri.file(path).fsPath, null);
    summary.deleted++;
  }
  await tracker.recordDownloadedBatch(root, records, envName);
  return summary;
}
