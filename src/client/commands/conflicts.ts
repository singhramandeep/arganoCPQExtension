// "Resolve Conflicts with CPQ", "Revert to Last Fetched", "Compare with Last Fetched" and "Restore My Version": the user decides about
// scripts that differ from CPQ. Nothing here calls CPQ. The user's version is always stored before something replaces it.

import { existsSync } from "node:fs";
import { basename } from "node:path";
import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { sameText } from "../../shared/latest-library.ts";
import type { LibraryText } from "../../shared/latest-library.ts";
import type { CommandId } from "../../shared/permissions.ts";
import { scriptTargetOf } from "../../shared/pathing.ts";
import { formatTimestamp } from "../../shared/script-status.ts";
import { processOfPath } from "../../shared/selected-processes.ts";
import { isUnchanged, sameMeta, sameScript } from "../../shared/update-decision.ts";
import { localScript, writeScriptText } from "../apply-download.ts";
import type { ApplyDeps } from "../apply-download.ts";
import { showErrorMessage, showQuickPick, showWarningMessage } from "../dialogs.ts";
import { registerCommand } from "../register-command.ts";
import { BACKUP_DAYS, CPQ_VERSION_DAYS } from "../script-versions.ts";
import type { OpenConflict, ScriptVersions } from "../script-versions.ts";
import { openPanelTab } from "../panel-link.ts";
import { ORIGIN_WORDS, scriptHistory } from "../../shared/script-history.ts";
import type { HistoryVersion } from "../../shared/script-history.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf } from "../files.ts";

const VERSION_SCHEME = "argano-bml-cpq-version";
export const RESOLVE_COMMAND = "argano.bml.resolveConflicts";

export interface ConflictDeps extends ApplyDeps {
  service: Pick<EnvironmentService, "detect" | "environmentFolder" | "isUnselected">;
  output: vscode.OutputChannel;
}

/** A row of the Explorer or a file. */
export type ScriptSource = vscode.Uri | { path?: string; customerName?: string; environmentName?: string; envPath?: string; groupKind?: string; processVarName?: string };

/** Versions to compare with: read-only text that is never written to the workspace. */
class StoredTexts implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private count = 0;

  add(fileName: string, text: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: VERSION_SCHEME, path: `/${++this.count}/${fileName}` });
    this.texts.set(uri.toString(), text);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? "";
  }
}

const stored = new StoredTexts();

const nameOf = (codePath: string): string => scriptTargetOf(codePath)?.varName ?? basename(codePath);

/** Opens a comparison of the code and of the Meta file, for each that differs. The right side is the user's own file, so it can be edited. */
async function openComparison(codePath: string, other: LibraryText, local: LibraryText, otherName: string): Promise<void> {
  const show = async (path: string, text: string): Promise<void> => {
    await vscode.commands.executeCommand("vscode.diff", stored.add(basename(path), text), vscode.Uri.file(path), `${basename(path)}: ${otherName} ↔ yours`, { preview: false });
  };
  if (other.meta !== null && local.meta !== null && !sameMeta(other.meta, local.meta)) await show(metaPathOf(codePath), other.meta);
  if (!sameText(other.bml, local.bml)) await show(codePath, other.bml);
}

/** Writes a version over the user's, which is stored first. */
async function replaceMine(codePath: string, text: LibraryText, { versions }: ConflictDeps): Promise<void> {
  const mine = await localScript(codePath);
  if (mine !== null) await versions.backUp(codePath, mine);
  await writeScriptText(codePath, text);
}

/** A download, or the check of a Save, found another version of CPQ while the user decided. */
function warnChangedAgain(name: string): void {
  void showWarningMessage(`${name} changed on CPQ again in the meantime. Resolve the conflict again.`);
}

async function resolveDeleted(codePath: string, { versions }: ConflictDeps): Promise<void> {
  const name = nameOf(codePath);
  const choice = await showWarningMessage(`CPQ no longer has ${name}.`, { modal: true, detail: "Keep Mine leaves it on this computer as a new script. Delete moves its files to the Recycle Bin. Nothing changes on CPQ." }, "Keep Mine", "Delete");
  if (choice === undefined) return;
  // A download can find the script again while the question is open.
  const decided = versions.conflict(codePath);
  if (decided?.cpq !== null) {
    warnChangedAgain(name);
    return;
  }
  if (choice === "Delete") {
    const mine = await localScript(codePath);
    if (mine !== null) await versions.backUp(codePath, mine);
    for (const path of [codePath, metaPathOf(codePath)]) if (existsSync(path)) await vscode.workspace.fs.delete(vscode.Uri.file(path), { useTrash: true });
  }
  await versions.clearConflict(codePath, decided);
  await versions.forgetFetched(codePath);
  if (versions.conflict(codePath) !== undefined) warnChangedAgain(name);
}

/** Shows both versions and then asks. Without an answer the conflict stays open. */
export async function resolveConflict(codePath: string, deps: ConflictDeps): Promise<void> {
  const { service, tracker, versions } = deps;
  const conflict = versions.conflict(codePath);
  const local = await localScript(codePath);
  if (conflict === undefined || local === null) return;
  const { cpq } = conflict;
  if (cpq === null) return resolveDeleted(codePath, deps);
  const name = nameOf(codePath);
  /** False, after telling the user, when CPQ changed again since `decided`. That conflict stays open. */
  const accept = async (version: LibraryText, decided: OpenConflict): Promise<boolean> => {
    await versions.clearConflict(codePath, decided);
    // Also with a newer conflict: the user saw this version, and the next comparison needs it.
    await versions.setFetched(codePath, version);
    if (versions.conflict(codePath) === undefined) return true;
    warnChangedAgain(name);
    return false;
  };
  const record = (version: LibraryText): Promise<void> => tracker.recordDownloadedScript(codePath, version, service.detect(codePath)?.environment.name ?? "");
  /** Records the user's own text, because the status compares it exactly: other blank space at the end is no other version. */
  const acceptSame = async (mine: LibraryText, decided: OpenConflict): Promise<void> => {
    if (!(await accept(mine, decided))) return;
    await record(mine);
    void vscode.window.showInformationMessage(`${name} is the same as on CPQ now.`);
  };
  if (sameScript(local, cpq)) return acceptSame(local, conflict);
  await openComparison(codePath, cpq, local, "CPQ");
  const choice = await showWarningMessage(
    `${name} was changed on CPQ and on this computer. To combine them, edit your side of the comparison and choose Keep Mine.`,
    "Keep Mine",
    "Use CPQ's",
  );
  if (choice === undefined) return;
  // The user can have edited it in the comparison. Read before the check below, because reading can wait.
  const mine = await localScript(codePath);
  // The question can stay open for hours. An answer is only about the version that was shown.
  const now = versions.conflict(codePath);
  if (now === undefined || now.cpq === null || !sameScript(now.cpq, cpq)) {
    warnChangedAgain(name);
    return;
  }
  if (choice === "Keep Mine") {
    if (mine !== null && sameScript(mine, cpq)) return acceptSame(mine, now);
    if (!(await accept(cpq, now))) return;
    void vscode.window.showInformationMessage(`Your version of ${name} is kept. It differs from CPQ, so it turns green only after you deploy it.`);
    return;
  }
  await replaceMine(codePath, cpq, deps);
  if (!(await accept(cpq, now))) return;
  await record(cpq);
  void vscode.window.showInformationMessage(`${name} is now CPQ's version. Yours can be brought back for ${BACKUP_DAYS} days with Restore My Version.`);
}

const pathOf = (source: ScriptSource | undefined): string | undefined => {
  if (source === undefined) return vscode.window.activeTextEditor?.document.uri.fsPath;
  return "fsPath" in source ? source.fsPath : source.path;
};

/** The library a command is about, or null for every other file. */
function scriptOf(source: ScriptSource | undefined): string | null {
  const path = pathOf(source);
  const target = path === undefined ? null : scriptTargetOf(path);
  return target === null ? null : vscode.Uri.file(target.codePath).fsPath;
}

async function resolveConflicts(deps: ConflictDeps, source?: ScriptSource): Promise<void> {
  const { service, versions } = deps;
  const script = source === undefined ? null : scriptOf(source);
  if (script !== null && versions.conflict(script) !== undefined) return resolveConflict(script, deps);
  const { customerName, environmentName } = source === undefined || "fsPath" in source ? {} : source;
  const folder = customerName !== undefined && environmentName !== undefined ? service.environmentFolder(customerName, environmentName) : null;
  const open = versions.conflicts(folder ?? undefined);
  if (open.length === 0) {
    void vscode.window.showInformationMessage("No script waits for a decision.");
    return;
  }
  const items = open.map(({ path, cpq, at }) => ({
    label: nameOf(path),
    description: cpq === null ? "deleted on CPQ" : "changed on CPQ and here",
    detail: `${path} · found ${formatTimestamp(at)}`,
    path,
  }));
  const picked = items.length === 1 ? items[0] : await showQuickPick(items, { title: `${counted(items.length, "script")} to decide about`, placeHolder: "Open a script to compare both versions", matchOnDetail: true });
  if (picked !== undefined) await resolveConflict(picked.path, deps);
}

const NOT_FETCHED = "The version last fetched from CPQ is not known on this computer. Run Download Code once; it keeps your changes.";

async function compareWithFetched({ versions }: ConflictDeps, source?: ScriptSource): Promise<void> {
  const script = scriptOf(source);
  const local = script === null ? null : await localScript(script);
  if (script === null || local === null) return;
  const fetched = versions.fetched(script);
  if (fetched === null) return void vscode.window.showInformationMessage(NOT_FETCHED);
  if (isUnchanged(local, fetched)) return void vscode.window.showInformationMessage(`${nameOf(script)} has no changes since it was last fetched.`);
  await openComparison(script, fetched, local, `fetched ${formatTimestamp(fetched.at)}`);
}

async function revertToFetched(deps: ConflictDeps, source?: ScriptSource): Promise<void> {
  const { versions } = deps;
  const script = scriptOf(source);
  const local = script === null ? null : await localScript(script);
  if (script === null || local === null) return;
  const name = nameOf(script);
  if (versions.conflict(script) !== undefined) return resolveConflict(script, deps);
  const fetched = versions.fetched(script);
  if (fetched === null) return void vscode.window.showInformationMessage(NOT_FETCHED);
  if (isUnchanged(local, fetched)) return void vscode.window.showInformationMessage(`${name} has no changes since it was last fetched.`);
  const detail = `Its code and Meta file go back to the version of ${formatTimestamp(fetched.at)}. Nothing changes on CPQ. Restore My Version brings your changes back for ${BACKUP_DAYS} days.`;
  if ((await showWarningMessage(`Revert ${name} to the version last fetched from CPQ?`, { modal: true, detail }, "Revert")) !== "Revert") return;
  await replaceMine(script, fetched, deps);
  void vscode.window.showInformationMessage(`${name} is reverted to the version last fetched from CPQ.`);
}

/** Whether a script belongs to the row: BML and the environment have all, the other rows their own. */
function isBelow(path: string, { groupKind, processVarName }: Exclude<ScriptSource, vscode.Uri>): boolean {
  const process = processOfPath(path);
  if (groupKind === "util") return process === undefined;
  if (groupKind === "commerce") return process !== undefined;
  return groupKind !== "commerceProcess" || (processVarName !== undefined && process?.toLowerCase() === processVarName.toLowerCase());
}

async function revertAll(deps: ConflictDeps, source?: ScriptSource): Promise<void> {
  const { service, tracker, versions } = deps;
  if (source === undefined || "fsPath" in source || source.customerName === undefined || source.environmentName === undefined) return;
  const root = service.environmentFolder(source.customerName, source.environmentName);
  if (root === null) return;
  const changed: { label: string; description: string; path: string; fetched: LibraryText }[] = [];
  for (const known of tracker.scriptsFromCpq(root).filter((path) => isBelow(path, source))) {
    const path = vscode.Uri.file(known).fsPath;
    const fetched = versions.fetched(path);
    const local = fetched === null || versions.conflict(path) !== undefined ? null : await localScript(path);
    if (fetched === null || local === null || isUnchanged(local, fetched)) continue;
    changed.push({ label: nameOf(path), description: `last fetched ${formatTimestamp(fetched.at)}`, path, fetched });
  }
  if (changed.length === 0) return void vscode.window.showInformationMessage("No script here has changes that can be reverted.");
  const chosen = await showQuickPick(changed, { canPickMany: true, title: "Revert to Last Fetched", placeHolder: "Tick the scripts whose changes you do not want" });
  if (chosen === undefined || chosen.length === 0) return;
  const detail = `${chosen.map(({ label }) => label).slice(0, 15).join("\n")}${chosen.length > 15 ? `\nand ${chosen.length - 15} more` : ""}\n\nNothing changes on CPQ. Restore My Version brings your changes back for ${BACKUP_DAYS} days.`;
  if ((await showWarningMessage(`Revert ${counted(chosen.length, "script")} to the version last fetched from CPQ?`, { modal: true, detail }, "Revert")) !== "Revert") return;
  for (const { path, fetched } of chosen) await replaceMine(path, fetched, deps);
  void vscode.window.showInformationMessage(`${counted(chosen.length, "script")} reverted to the version last fetched from CPQ.`);
}

/** Every stored version of a script, for the Versions tab. Newest first. */
export function historyOf(codePath: string, versions: Pick<ScriptVersions, "fetched" | "backups">): HistoryVersion[] {
  return scriptHistory({ fetched: versions.fetched(codePath), replaced: versions.backups(codePath, "replaced"), mine: versions.backups(codePath) });
}

const titleOf = ({ origin, at }: HistoryVersion): string => `${ORIGIN_WORDS[origin].title}, ${formatTimestamp(at)}`;

/** Compares a stored version with a newer one, or with the user's file, which can be edited there. */
export async function compareStored(codePath: string, version: HistoryVersion, newer: HistoryVersion | null): Promise<void> {
  const name = basename(codePath);
  const right = newer === null ? vscode.Uri.file(codePath) : stored.add(name, newer.bml);
  await vscode.commands.executeCommand("vscode.diff", stored.add(name, version.bml), right, `${name}: ${titleOf(version)} ↔ ${newer === null ? "your file" : titleOf(newer)}`, { preview: false });
}

export async function openStored(codePath: string, version: HistoryVersion): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(stored.add(basename(codePath), version.bml)), { viewColumn: vscode.ViewColumn.One, preview: false });
}

/** Puts a stored version in the user's file, after a question. False when the user did not want it. */
export async function restoreStored(codePath: string, version: HistoryVersion, deps: ConflictDeps): Promise<boolean> {
  const name = nameOf(codePath);
  const files = version.meta === null ? "Its code changes" : "Its code and Meta file change";
  const detail = `${ORIGIN_WORDS[version.origin].title}. ${files} on this computer only; nothing changes on CPQ until you save or deploy. What you have now is stored first, for ${BACKUP_DAYS} days.`;
  if ((await showWarningMessage(`Restore ${name} to the version of ${formatTimestamp(version.at)}?`, { modal: true, detail }, "Restore")) !== "Restore") return false;
  await replaceMine(codePath, { bml: version.bml, meta: version.meta }, deps);
  void vscode.window.showInformationMessage(`${name} is the version of ${formatTimestamp(version.at)} now, on this computer only.`);
  return true;
}

/** The Versions tab shows the versions of a script that is there. For a deleted one, or one of a process that is not selected, they are picked from a list. */
async function showVersions(script: string | null, count: number, service: Pick<EnvironmentService, "isUnselected">): Promise<boolean> {
  if (script === null || count === 0 || service.isUnselected(script) || !existsSync(script) || scriptTargetOf(script) === null) return false;
  await openPanelTab(vscode.Uri.file(script), "versions");
  return true;
}

/** From a script: its own versions. From the Command Palette without one: all, also of files that are gone. */
async function restoreMine(deps: ConflictDeps, source?: ScriptSource): Promise<void> {
  const path = pathOf(source);
  const script = scriptOf(source) ?? (path !== undefined && isBmlPath(path) ? path : undefined);
  const own = script === undefined ? [] : deps.versions.backups(script);
  if (source !== undefined && own.length === 0) return void vscode.window.showInformationMessage(`There is no earlier version of yours for this script. They are kept for ${BACKUP_DAYS} days.`);
  if (await showVersions(script ?? null, own.length, deps.service)) return;
  const backups = own.length > 0 ? own : deps.versions.backups();
  if (backups.length === 0) return void vscode.window.showInformationMessage(`There are no earlier versions of yours. One is stored for ${BACKUP_DAYS} days whenever a revert, a delete or Use CPQ's replaces your script.`);
  const items = backups.map((backup) => ({ label: basename(backup.path), description: `replaced ${formatTimestamp(backup.at)}`, detail: backup.path, backup }));
  const picked = await showQuickPick(items, { title: "Restore My Version", placeHolder: "The version to put back. The one you have now is stored too.", matchOnDetail: true });
  if (picked === undefined) return;
  const { path: target, bml, meta } = picked.backup;
  await replaceMine(target, { bml, meta }, deps);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(target)));
}

/** Puts a version that a Save or Deploy replaced on CPQ in the user's file. CPQ gets it only when the user saves it there. */
async function restoreCpqs(deps: ConflictDeps, source?: ScriptSource): Promise<void> {
  const script = scriptOf(source);
  const versions = deps.versions.backups(script ?? undefined, "replaced");
  if (versions.length === 0) return void vscode.window.showInformationMessage(`No earlier version of CPQ is stored${script === null ? "" : ` for ${nameOf(script)}`}. One is stored for ${CPQ_VERSION_DAYS} days whenever your Save or Deploy replaces it.`);
  if (await showVersions(script, versions.length, deps.service)) return;
  const items = versions.map((version) => ({ label: basename(version.path), description: `on CPQ until ${formatTimestamp(version.at)}`, detail: version.path, version }));
  const picked = await showQuickPick(items, { title: "Restore CPQ's Earlier Version", placeHolder: "Changes only the file on this computer. Save it to CPQ afterwards.", matchOnDetail: true });
  if (picked === undefined) return;
  const { path, bml, meta } = picked.version;
  await replaceMine(path, { bml, meta }, deps);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(path)));
  void vscode.window.showInformationMessage(`${nameOf(path)} is the earlier version of CPQ now, on this computer only. Validate it, then save or deploy it.`);
}

/** Tells the user after a download, and opens the list on a click. */
export function askAboutConflicts({ customer, environment }: { customer: string; environment: { name: string } }, root: string, versions: ApplyDeps["versions"]): void {
  const count = versions.conflicts(root).length;
  if (count === 0) return;
  const text = `${counted(count, "script")} ${count === 1 ? "needs" : "need"} your decision, because CPQ changed or deleted ${count === 1 ? "it" : "them"}. Your versions are not replaced.`;
  void showWarningMessage(text, "Resolve").then((choice) => (choice === "Resolve" ? vscode.commands.executeCommand(RESOLVE_COMMAND, { customerName: customer, environmentName: environment.name }) : undefined));
}

export function registerConflicts(context: vscode.ExtensionContext, deps: ConflictDeps): void {
  const register = (name: CommandId, run: (deps: ConflictDeps, source?: ScriptSource) => Promise<void>): vscode.Disposable =>
    registerCommand(name, async (source?: ScriptSource) => {
      try {
        await run(deps, source);
      } catch (error) {
        log(deps.output, `${name} failed`, error);
        void showErrorMessage(`This did not work: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(VERSION_SCHEME, stored),
    register(RESOLVE_COMMAND, resolveConflicts),
    register("argano.bml.revertToFetched", revertToFetched),
    register("argano.bml.revertAllToFetched", revertAll),
    register("argano.bml.compareWithFetched", compareWithFetched),
    register("argano.bml.restoreMyVersion", restoreMine),
    register("argano.bml.restoreCpqVersion", restoreCpqs),
  );
}
