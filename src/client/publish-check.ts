// Asks CPQ what it has just before Save and Deploy, so that nobody's change is replaced unseen. What counts as unseen is
// decided in src/shared/publish-check.ts. A Util library is read alone when that is certain enough; else the full download is
// read, which also updates the other scripts by the rules of Download Code.

import { environmentLabel } from "../shared/environment-tags.ts";
import * as vscode from "vscode";
import { libraryInDownload } from "../shared/latest-library.ts";
import type { LibraryText } from "../shared/latest-library.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { normalizePath, scriptTargetOf } from "../shared/pathing.ts";
import { codeOfUtil, isCertainlySameUtil, mayReplace } from "../shared/publish-check.ts";
import { isOnCpq, sameScript, withMetaOf } from "../shared/update-decision.ts";
import { cpqRelativePath } from "../shared/validate.ts";
import { extractZip } from "../shared/zip.ts";
import type { ApplyDeps } from "./apply-download.ts";
import { noteRefused } from "./action-scope.ts";
import { askAboutConflicts } from "./commands/conflicts.ts";
import { writeExtractedFiles } from "./commands/download.ts";
import type { ServerTarget } from "./commands/validate.ts";
import { downloadAdminMeta, fetchUtilLibrary } from "./cpq-api.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { withElapsed } from "./progress.ts";

export const CHECK_SETTING = "publish.checkCpqFirst";

export interface CheckDeps extends ApplyDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
}

/** Production is always checked. */
const isTurnedOff = ({ selected }: ServerTarget): boolean =>
  selected.environment.type !== "prod" && vscode.workspace.getConfiguration("argano.bml").get<boolean>(CHECK_SETTING) === false;

/** Null also for a library in a folder below `bmlLibrary`: its name alone can mean another library on CPQ. */
const utilNameOf = (path: string): string | null => {
  const target = scriptTargetOf(path);
  return target?.kind === "util" && cpqRelativePath(path)?.split("/").length === 4 ? target.varName : null;
};

/** Whether a download has code of the Commerce process of this script. Without it, the download says nothing about the script. */
function hasProcessOf(entries: readonly { path: string }[], relativeBml: string): boolean {
  const [root, definitions, process] = relativeBml.toLowerCase().split("/");
  const start = `${root}/${definitions}/${process}/`;
  return entries.some(({ path }) => isBmlPath(path) && normalizePath(path).toLowerCase().startsWith(start));
}

/** What CPQ has now, or null when it does not have the script. */
async function readFromCpq({ uri, selected, password }: ServerTarget, deps: CheckDeps, signal: AbortSignal): Promise<LibraryText | null> {
  const { service, versions, output } = deps;
  const path = uri.fsPath;
  const utilName = utilNameOf(path);
  const known = [versions.fetched(path), versions.sent(path)].filter((version) => version !== null);
  if (utilName !== null && known.length > 0) {
    try {
      const answer = await fetchUtilLibrary(selected.environment, password, utilName, signal);
      const same = known.find((version) => isCertainlySameUtil(answer, version));
      if (same !== undefined) return same;
    } catch (error) {
      if (signal.aborted) throw error;
      log(output, `Could not read ${utilName} alone, so the full download is read`, error);
    }
  }
  const since = versions.mark();
  const zip = await downloadAdminMeta(selected.environment, password, signal);
  const entries = extractZip(zip);
  const relativeBml = cpqRelativePath(path) ?? "";
  const cpq = libraryInDownload(entries, relativeBml);
  if (cpq === null && known.length > 0 && scriptTargetOf(path)?.kind !== "util" && !hasProcessOf(entries, relativeBml)) throw new Error("The download of CPQ has no code of this commerce process.");
  const root = service.detect(path) === null ? null : service.folderOf(path);
  if (root !== null) {
    const before = versions.conflicts(root).length;
    try {
      await writeExtractedFiles(root, entries, selected, deps, since, output, path);
      if (versions.conflicts(root).length > before) askAboutConflicts(selected, root, versions);
    } catch (error) {
      // The answer for this script is known; the others are as they were.
      log(output, "Could not update the other scripts from the download", error);
    }
  }
  return cpq === null ? null : { bml: cpq.bml, meta: cpq.meta };
}

/** Asks before sending in spite of a problem. Every other answer means no. */
async function sendAnyway(verb: string, message: string, detail: string): Promise<boolean> {
  const button = `${verb} Anyway`;
  return (await showWarningMessage(message, { modal: true, detail }, button)) === button;
}

/**
 * False when the script must not be sent, after telling the user. A change on CPQ becomes a Conflict; the caller stops for it
 * as for every other one. CPQ's version is stored before it is replaced.
 * `since`: `versions.mark()` from before `upload` was read. A download that ran since then can have put a newer version of
 * CPQ in the file, and `upload` is still the old one.
 */
export async function checkBeforeSending(target: ServerTarget, upload: LibraryText, since: number, verb: string, deps: CheckDeps): Promise<boolean> {
  if (isTurnedOff(target)) return true;
  const { service, tracker, versions, output } = deps;
  const { uri: { fsPath: path }, selected } = target;
  const name = scriptTargetOf(path)?.varName ?? path;
  const label = environmentLabel(selected.customer, selected.environment);
  const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

  let isCancelled = false;
  let cpq: LibraryText | null;
  try {
    cpq = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Checking whether ${name} changed on ${label}...`, cancellable: true },
      (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => {
          isCancelled = true;
          controller.abort();
        });
        return readFromCpq(target, deps, controller.signal);
      },
    );
    if (isCancelled) throw new Error("cancelled");
  } catch (error) {
    if (isCancelled) {
      void vscode.window.showInformationMessage(`${verb} cancelled. Nothing was sent to CPQ.`);
      return false;
    }
    log(output, `Checking ${name} on ${label} failed`, error);
    return (await sendAnyway(verb, `Could not check whether ${name} changed on ${label}.`, `${reasonOf(error)}\n\nIf somebody changed this script on CPQ, sending replaces that change without showing it to you.`)) && !stopIfChangedHere();
  }
  if (stopIfChangedHere()) return false;

  const isOwn = service.detect(path) !== null;
  const sent = isOwn ? versions.sent(path) : null;
  const mayGo = mayReplace({
    cpq,
    upload,
    sent,
    fetched: isOwn ? versions.fetched(path) : null,
    isKnown: cpq !== null && tracker.isKnownOnCpq(path, cpq),
    wasOnCpq: isOwn && tracker.serverPresenceOf(path) === "present",
  });
  if (!mayGo && isOwn) {
    const theirs = cpq === null ? null : withMetaOf(cpq, upload);
    try {
      await versions.setConflict(path, theirs);
      await tracker.recordDownloadedScript(path, theirs, selected.environment.name);
      return true;
    } catch (error) {
      // The change is certain, so there is no way to go on.
      log(output, `Could not store the version of ${name} on ${label}`, error);
      void showErrorMessage(`${verb} stopped: somebody changed or deleted ${name} on CPQ, and that version could not be stored on this computer: ${reasonOf(error)}`);
      return false;
    }
  }
  let stored = "CPQ's version is stored: Restore CPQ's Earlier Version brings it back.";
  let isStored = true;
  try {
    if (cpq !== null && !isOnCpq(cpq, upload)) await versions.keepCpqVersion(path, cpq);
    // The last Save did arrive. Its text is the fetched version now, because the next one takes its place in the store.
    if (cpq !== null && sent !== null && isOnCpq(cpq, sent)) await versions.setFetched(path, sent);
  } catch (error) {
    log(output, `Could not store the version of ${name} on ${label}`, error);
    isStored = false;
    stored = `Sending replaces CPQ's version. It could not be stored on this computer, so Restore CPQ's Earlier Version cannot bring it back: ${reasonOf(error)}`;
  }
  if (mayGo && isStored) return true;
  // Outside the folder of its environment no version of the script is known, and no Conflict can be kept.
  const message = mayGo ? `Could not store CPQ's version of ${name}.` : `${label} already has ${name}, with other code than yours.`;
  return (await sendAnyway(verb, message, stored)) && !stopIfChangedHere();

  /** True, after telling the user, when a download changed the script since `upload` was read. */
  function stopIfChangedHere(): boolean {
    // An open Conflict has its own message.
    if (!versions.changedSince(path, since) || versions.conflict(path) !== undefined) return false;
    noteRefused("conflict");
    void showWarningMessage(`${verb} stopped: ${name} was updated on this computer in the meantime, for example by a download. Nothing was sent. Look at the script, then try again.`);
    return true;
  }
}

/** Reads a Util library back after CPQ accepted it. Other code than was sent becomes a Conflict. Commerce has no quick request for it. */
export async function readBack({ uri, selected, password }: ServerTarget, upload: LibraryText, since: number, { service, versions, output }: CheckDeps): Promise<void> {
  const name = utilNameOf(uri.fsPath);
  if (name === null || service.detect(uri.fsPath) === null) return;
  try {
    const bml = codeOfUtil(await fetchUtilLibrary(selected.environment, password, name));
    if (bml === null || sameScript({ bml, meta: null }, { bml: upload.bml, meta: null })) return;
    // A later Save, download or decision: this answer says nothing about it.
    if (versions.changedSince(uri.fsPath, since)) return;
    await versions.setConflict(uri.fsPath, { bml, meta: upload.meta });
    const choice = await showWarningMessage(`CPQ has other code for ${name} than you sent. Somebody saved it at the same time, or CPQ changed it.`, "Compare");
    if (choice === "Compare") await vscode.commands.executeCommand("argano.bml.resolveConflicts", uri);
  } catch (error) {
    log(output, `Could not read ${name} back after sending it`, error);
  }
}
