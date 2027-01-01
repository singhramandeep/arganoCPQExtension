// Reads and writes the Open Workspace: the copies of All Code that the user can edit. Where a copy lies and what its state
// is comes from src/shared/open-workspace.ts. Nothing here calls CPQ.

import { existsSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import type { ScriptOrigin } from "../shared/all-code.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { buildCopyMetadata } from "../shared/meta-actions.ts";
import { configMeta } from "../shared/config-meta.ts";
import { createMetaTemplate, parseMeta, serializeMeta } from "../shared/meta.ts";
import type { ScriptMeta } from "../shared/meta.ts";
import { CHOSEN_TYPES_FILE, parseChosenTypes, serializeChosenTypes, typeKey } from "../shared/script-types.ts";
import type { ChosenTypes, FoundScriptType } from "../shared/script-types.ts";
import { categoryOfFile, copyState, cpqVersion, isSameScript, originPathOf, pathIn, processVarNameOf, serializeOrigin, workspaceScriptOf } from "../shared/open-workspace.ts";
import type { CopyOrigin, CopyState, WorkspaceScript } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { COUNT_SERVER_SCRIPTS_SETTING, countedServerScripts } from "../shared/server-scripts.ts";
import type { CountedScript } from "../shared/server-scripts.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import { metaPathOf, replaceTextFile, writeTextFile } from "./files.ts";
import { loadKnownCommerceAttributes } from "./meta-context.ts";
import { trackMetadataSync } from "./metadata-sync.ts";
import { scriptDeleted, writesAs } from "./script-writes.ts";
import { configTargetOf, nameOf, processOfScript, readAllCodeIndex, readOrigin, textAt, workspaceTargetOf } from "./workspace-target.ts";

const changedCopies = new vscode.EventEmitter<void>();
/** A copy was made or reset, or its Script type changed. */
export const onDidChangeCopies = changedCopies.event;

/** For Get All Code, which changes what a copy is compared with. */
export const copiesChanged = (): void => changedCopies.fire();

const chosenTypesPath = (root: string): string => join(root, OPEN_WORKSPACE_FOLDER, CHOSEN_TYPES_FILE);

export const readChosenTypes = (root: string): ChosenTypes => parseChosenTypes(textAt(chosenTypesPath(root)) ?? "");

/** Keeps the Script type that the user chose; null goes back to the type of the path. */
async function keepChosenType(root: string, segments: readonly string[], type: FoundScriptType | null): Promise<void> {
  const chosen = new Map(readChosenTypes(root));
  if (type !== null) chosen.set(typeKey(segments), type);
  else if (!chosen.delete(typeKey(segments))) return;
  await writeTextFile(chosenTypesPath(root), serializeChosenTypes(chosen));
}

export async function chooseType(root: string, segments: readonly string[], type: FoundScriptType | null): Promise<void> {
  await keepChosenType(root, segments, type);
  changedCopies.fire();
}

/** The left side of Show Changes. */
const CPQ_VERSION_SCHEME = "argano-cpq-version";

export interface Copy {
  origin: CopyOrigin;
  state: CopyState;
  /** The version in All Code now; null when it does not have the script. */
  latest: string | null;
}

/** A script that was written here and is in CPQ now has no file about its CPQ version, so All Code gives it. */
function originInAllCode({ area, root, segments }: WorkspaceScript, latest: string | null): CopyOrigin | null {
  if (area !== "openWorkspace" || latest === null) return null;
  const { files, processes } = readAllCodeIndex(root);
  const known = files.get(segments.join("/")) ?? { location: "", added: "", modified: "" };
  return { ...known, code: latest, process: processVarNameOf(categoryOfFile(segments).process, processes), seen: latest };
}

/** What is known of a copy; null when the file about its CPQ version is gone or cannot be read. */
export function readCopy(codePath: string): Copy | null {
  const script = workspaceScriptOf(codePath);
  if (script === null) return null;
  const open = vscode.workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === vscode.Uri.file(codePath).fsPath);
  const text = open?.getText() ?? textAt(codePath);
  if (text === null) return null;
  const inAllCode = textAt(pathIn("allCode", script));
  const origin = readOrigin(codePath) ?? originInAllCode(script, inAllCode);
  if (origin === null) return null;
  const latest = isSameScript(origin, readAllCodeIndex(script.root).files.get(script.segments.join("/"))) ? inAllCode : null;
  return { origin, latest, state: copyState(text, origin, latest) };
}

export interface CopySource extends ScriptOrigin {
  root: string;
  segments: readonly string[];
  code: string;
}

/** The metadata a script would get. Used for the read-only lists, and written when a copy is made. */
export async function metadataFor(target: ScriptTarget, source: string, output: vscode.OutputChannel): Promise<{ meta: ScriptMeta; attributesKnown: boolean }> {
  const knownAttributes = await loadKnownCommerceAttributes(target.codePath, target.process, output);
  return { meta: buildCopyMetadata({ kind: target.kind, variableName: target.varName, source, knownAttributes }), attributesKnown: knownAttributes !== undefined };
}

/** Makes the copy and gives its path. A copy that is there already stays as it is. */
export async function copyToOpenWorkspace(source: CopySource, output: vscode.OutputChannel): Promise<string> {
  const { root, segments, code, location, added, modified } = source;
  const script = { root, segments: [...segments] };
  const path = pathIn("openWorkspace", script);
  if (existsSync(path)) return path;
  const inAllCode = textAt(pathIn("allCode", script));
  const process = processVarNameOf(categoryOfFile(segments).process, readAllCodeIndex(root).processes);
  await writeTextFile(originPathOf(path), serializeOrigin({ code, location, added, modified, process, seen: inAllCode }));
  await writesAs(pathIn("openWorkspace", { root, segments: [...segments] }), "downloaded", () => writeScript(root, [...segments], code, output));
  return path;
}

/** Writes a script that is not there yet, with its metadata. */
export async function writeScript(root: string, segments: string[], code: string, output: vscode.OutputChannel): Promise<void> {
  const path = pathIn("openWorkspace", { root, segments });
  // A script with this name that was deleted can have left its chosen type behind.
  await keepChosenType(root, segments, null);
  const target = workspaceTargetOf(path);
  if (target !== null) await writeTextFile(metaPathOf(path), serializeMeta((await metadataFor(target, code, output)).meta));
  else if (configTargetOf(path) !== null) await writeTextFile(metaPathOf(path), serializeMeta(configMeta(code, nameOf(segments), null)));
  // Last, so that the checks find the metadata when they see the script.
  await writeTextFile(path, code);
  changedCopies.fire();
}

/** Puts the CPQ version back in a copy. The description of the user stays. */
export async function resetCopy(codePath: string, output: vscode.OutputChannel): Promise<void> {
  const copy = readCopy(codePath);
  const script = workspaceScriptOf(codePath);
  if (copy === null || script === null) throw new Error("the CPQ version of this copy is not known");
  const code = cpqVersion(copy.origin, copy.latest);
  const dates = copy.state.changedInCpq ? readAllCodeIndex(script.root).files.get(script.segments.join("/")) : undefined;
  await writesAs(codePath, "downloaded", () => replaceTextFile(codePath, code));
  await writeTextFile(originPathOf(codePath), serializeOrigin({ ...copy.origin, ...dates, code, seen: copy.latest }));
  changedCopies.fire();
  if (configTargetOf(codePath) !== null) return trackMetadataSync(codePath, () => syncConfigMeta(codePath, code));
  const target = workspaceTargetOf(codePath);
  if (target === null) return;
  await trackMetadataSync(codePath, async () => {
    const { meta } = await metadataFor(target, code, output);
    const old = parseMeta(textAt(metaPathOf(codePath)) ?? "").meta;
    const text = serializeMeta({ ...meta, description: old?.description ?? meta.description });
    if (existsSync(metaPathOf(codePath))) await replaceTextFile(metaPathOf(codePath), text);
    else await writeTextFile(metaPathOf(codePath), text);
  });
}

/** Moves a copy and the files beside it to the Recycle Bin. All Code keeps the CPQ version. */
export async function deleteCopy(codePath: string): Promise<void> {
  const script = workspaceScriptOf(codePath);
  if (script?.area !== "openWorkspace") throw new Error("this script is not in the Open Workspace");
  for (const path of [codePath, metaPathOf(codePath), originPathOf(codePath)]) {
    if (existsSync(path)) await vscode.workspace.fs.delete(vscode.Uri.file(path), { useTrash: true });
  }
  scriptDeleted(codePath);
  await keepChosenType(script.root, script.segments, null);
  const top = join(script.root, OPEN_WORKSPACE_FOLDER);
  for (let folder = dirname(codePath); folder.length > top.length && readdirSync(folder).length === 0; folder = dirname(folder)) rmdirSync(folder);
  changedCopies.fire();
}

/** "Delete Modifications" and, for a script that CPQ does not have, "Delete". */
export async function deleteCopyCommand(source: vscode.Uri | { path?: string } | undefined, output: vscode.OutputChannel): Promise<void> {
  const path = source === undefined ? vscode.window.activeTextEditor?.document.uri.fsPath : "fsPath" in source ? source.fsPath : source.path;
  if (path === undefined || workspaceScriptOf(path)?.area !== "openWorkspace") return;
  const name = nameOf(workspaceScriptOf(path)?.segments ?? []);
  const copy = readCopy(path);
  if (copy === null || copy.state.edited || descriptionOf(path) !== "") {
    const detail = copy === null ? "CPQ does not have this script. It goes to the Recycle Bin." : "Your copy will be removed from the Open Workspace and goes to the Recycle Bin. The CPQ version stays in All Code.";
    const button = copy === null ? "Delete" : "Delete Modifications";
    if ((await showWarningMessage(copy === null ? `Delete ${name}?` : `Delete your modifications of ${name}?`, { modal: true, detail }, button)) !== button) return;
  }
  try {
    await deleteCopy(path);
    void vscode.window.showInformationMessage(`${name} is removed from the Open Workspace.`);
  } catch (error) {
    output.appendLine(`Deleting ${path} failed: ${String(error)}`);
    void showErrorMessage(`${name} could not be deleted. Close programs that use it, then try again.`);
  }
}

/** The metadata file of a configuration copy holds only a description, so it is made when there is one to save. */
export async function ensureDescriptionFile(codePath: string): Promise<void> {
  const script = workspaceScriptOf(codePath);
  if (script?.area !== "openWorkspace" || existsSync(metaPathOf(codePath))) return;
  if (configTargetOf(codePath) !== null) return syncConfigMeta(codePath, textAt(codePath) ?? "");
  const name = nameOf(script.segments);
  const { name: shown, variableName, description, libraryFunctions, returnType, parameters } = createMetaTemplate("util", name, name);
  await writeTextFile(metaPathOf(codePath), serializeMeta({ name: shown, variableName, description, libraryFunctions, returnType, parameters }));
}

/** Makes the metadata file of a configuration copy agree with its code, and makes the file when there is none. */
export async function syncConfigMeta(codePath: string, code: string): Promise<void> {
  const target = configTargetOf(codePath);
  if (target === null) return;
  const path = metaPathOf(codePath);
  const text = textAt(path);
  const old = text === null ? null : parseMeta(text).meta;
  // A file that cannot be read can hold the user's own work.
  if (text !== null && old === null) return;
  const updated = serializeMeta(configMeta(code, target.varName, old));
  if (text === null) await writeTextFile(path, updated);
  else if (updated !== text) await replaceTextFile(path, updated);
}

export function descriptionOf(codePath: string): string {
  return parseMeta(textAt(metaPathOf(codePath)) ?? "").meta?.description ?? "";
}

export async function showChanges(codePath: string): Promise<void> {
  const uri = vscode.Uri.file(codePath);
  const name = codePath.split(/[\\/]/).pop() ?? codePath;
  await vscode.commands.executeCommand("vscode.diff", vscode.Uri.from({ scheme: CPQ_VERSION_SCHEME, path: `/cpq-version/${name}`, query: uri.fsPath }), uri, `${name}: CPQ version ↔ Open Workspace`);
}

export function registerCpqVersions(context: vscode.ExtensionContext): void {
  const changedVersions = new vscode.EventEmitter<vscode.Uri>();
  context.subscriptions.push(
    changedCopies,
    changedVersions,
    onDidChangeCopies(() => {
      for (const { uri } of vscode.workspace.textDocuments) if (uri.scheme === CPQ_VERSION_SCHEME) changedVersions.fire(uri);
    }),
    vscode.workspace.registerTextDocumentContentProvider(CPQ_VERSION_SCHEME, {
      onDidChange: changedVersions.event,
      provideTextDocumentContent: (uri) => {
        const copy = readCopy(uri.query);
        return copy === null ? "" : cpqVersion(copy.origin, copy.latest);
      },
    }),
  );
}

/** The scripts below All Code or the Open Workspace, each as its folders and its file. */
export function scriptFilesIn(folder: string): string[][] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(isBmlPath).map((file) => file.split(/[\\/]/));
}

/** The scripts that count besides the download, each once; none when the user turned the setting off. */
export function serverScriptsOf(root: string, selected: SelectedProcesses): CountedScript[] {
  if (vscode.workspace.getConfiguration().get<boolean>(COUNT_SERVER_SCRIPTS_SETTING) === false) return [];
  const paths = [ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER].flatMap((folder) => scriptFilesIn(join(root, folder)).map((file) => join(root, folder, ...file)));
  return countedServerScripts(paths, readAllCodeIndex(root).processes, selected);
}
