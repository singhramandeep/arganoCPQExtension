// Reads and writes the saved Script reviews of one environment: <environment folder>/metadata/script-reviews.json.
// The file holds customer code, so AI tools must never read it (see claude-hook-policy.ts and ADR 0009).

import { join } from "node:path";
import * as vscode from "vscode";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { normalizePath } from "../shared/pathing.ts";
import { cpqRelativePath, environmentRootOf } from "../shared/validate.ts";
import { REVIEW_STORE_FILE, clearReviews, emptyStore, parseReviewStore, putReview, serializeReviewStore } from "../shared/script-review-store.ts";
import type { ReviewStore, StoreParse, StoredReview } from "../shared/script-review-store.ts";
import { fileExists, log } from "./files.ts";

/** Where one script's review is kept: the environment's folder and the script's path inside it. */
export interface ReviewLocation {
  envRoot: string;
  key: string;
}

export const NOT_IN_ENVIRONMENT_NOTE = "Not saved: this script is not inside an environment folder.";

export function reviewStorePath(envRoot: string): string {
  return join(envRoot, "metadata", REVIEW_STORE_FILE);
}

/** The saved-review location of a script, or null for a loose script outside an environment folder. */
export function locateReview(filePath: string): ReviewLocation | null {
  const script = workspaceScriptOf(filePath);
  if (script !== null) return { envRoot: script.root, key: normalizePath(filePath).slice(script.root.length + 1) };
  const envRoot = environmentRootOf(filePath);
  const key = cpqRelativePath(filePath);
  return envRoot === null || key === null ? null : { envRoot, key };
}

const SEARCH_RESULT_NOTE = "Not saved: the code of a search result stays in memory. Choose Edit in Open Workspace to keep a review.";

/** Search results have the path of All Code, but their code must never reach a file. */
export const isKeptInMemory = (uri: vscode.Uri): boolean => uri.scheme !== "file" && workspaceScriptOf(uri.fsPath) !== null;

/** Reads the environment's store. A file that cannot be used comes back with `problem` set, and must not be overwritten. */
export async function loadReviewStore(envRoot: string, output: vscode.OutputChannel): Promise<StoreParse> {
  const uri = vscode.Uri.file(reviewStorePath(envRoot));
  if (!(await fileExists(uri))) return parseReviewStore(null);
  try {
    const parsed = parseReviewStore(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
    if (parsed.problem !== null) log(output, `Saved reviews in ${uri.fsPath} cannot be used: ${parsed.problem}`);
    if (parsed.skipped.length > 0) log(output, `Saved reviews this version cannot read are left in the file as they are: ${parsed.skipped.join(", ")}`);
    return parsed;
  } catch (error) {
    log(output, `Could not read ${uri.fsPath}`, error);
    return { store: emptyStore(), problem: error instanceof Error ? error.message : String(error), skipped: [] };
  }
}

/** Writes through a temporary file and a rename, so a crash never leaves half a file. */
async function writeReviewStore(envRoot: string, store: ReviewStore): Promise<void> {
  const target = vscode.Uri.file(reviewStorePath(envRoot));
  const temp = vscode.Uri.file(`${target.fsPath}.tmp`);
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, ".."));
  await vscode.workspace.fs.writeFile(temp, new TextEncoder().encode(serializeReviewStore(store)));
  await vscode.workspace.fs.rename(temp, target, { overwrite: true });
}

/** The last saved review of a script, or null. `problem` explains an unusable store file. */
export async function readSavedReview(location: ReviewLocation | null, output: vscode.OutputChannel): Promise<{ entry: StoredReview | null; problem: string | null }> {
  if (location === null) return { entry: null, problem: null };
  const parsed = await loadReviewStore(location.envRoot, output);
  return { entry: parsed.store.reviews[location.key] ?? null, problem: parsed.problem };
}

/** Saves a review. Returns why it was not saved (to show in the panel), or null when it was. */
export async function writeSavedReview(uri: vscode.Uri, entry: StoredReview, output: vscode.OutputChannel): Promise<string | null> {
  if (isKeptInMemory(uri)) return SEARCH_RESULT_NOTE;
  const location = locateReview(uri.fsPath);
  if (location === null) return NOT_IN_ENVIRONMENT_NOTE;
  const parsed = await loadReviewStore(location.envRoot, output);
  if (parsed.problem !== null) return `Not saved: ${REVIEW_STORE_FILE} could not be read (${parsed.problem}) and was left as it is. Fix or delete it.`;
  try {
    await writeReviewStore(location.envRoot, putReview(parsed.store, location.key, entry));
    return null;
  } catch (error) {
    log(output, `Could not save the review to ${reviewStorePath(location.envRoot)}`, error);
    return `Not saved: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Removes every saved review of an environment. Returns false when the file could not be changed (an unusable file is left as it is). */
export async function clearSavedReviews(envRoot: string, output: vscode.OutputChannel): Promise<boolean> {
  if (!(await fileExists(vscode.Uri.file(reviewStorePath(envRoot))))) return true;
  const parsed = await loadReviewStore(envRoot, output);
  if (parsed.problem !== null) return false;
  try {
    await writeReviewStore(envRoot, clearReviews(parsed.store));
    return true;
  } catch (error) {
    log(output, `Could not clear ${reviewStorePath(envRoot)}`, error);
    return false;
  }
}
