// The details of a script in All Code, the Open Workspace or a BML Search: what the panel on the right shows, and what its
// buttons do. A search result opens as a read-only document that is only in memory.

import { existsSync } from "node:fs";
import * as vscode from "vscode";
import type { ScriptOrigin } from "../shared/all-code.ts";
import { titleOfPlace } from "../shared/bml-search.ts";
import type { BmlSearchResult, LocalVersion } from "../shared/bml-search.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { categoryOfFile, cpqVersion, pathIn, workspaceScriptOf } from "../shared/open-workspace.ts";
import type { WorkspaceScript } from "../shared/open-workspace.ts";
import { configMeta } from "../shared/config-meta.ts";
import { diffCounts, diffLines } from "../shared/line-diff.ts";
import { countLines } from "../shared/script-size.ts";
import { typeLabel } from "../shared/script-types.ts";
import { loadConfigModel } from "./config-meta-form.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import { readOnlyListsHtml } from "./webviews/metadata-html.ts";
import { changeScriptType, chosenTypeOf } from "./script-type-commands.ts";
import { log, metaPathOf } from "./files.ts";
import { buildMetadataTab } from "./metadata-form.ts";
import type { MetadataTab } from "./metadata-form.ts";
import { productNamesOf } from "./config-attributes.ts";
import { downloadedLibraryOf } from "./local-libraries.ts";
import { askForRule, copyScripts, restOfRule, sayCopied, sayRuleIsUnknown } from "./rule-copies.ts";
import type { CopySource } from "./open-workspace.ts";
import { copyToOpenWorkspace, descriptionOf, metadataFor, readCopy, resetCopy, showChanges } from "./open-workspace.ts";
import { ResultVersions } from "./result-versions.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import { attributesHint, cpqPlaceHtml, DETAILS_ACTIONS, detailsHtml, detailsTabHtml, workspaceVersionsHtml } from "./webviews/script-details-html.ts";
import type { DetailsAction, ScriptDetails } from "./webviews/script-details-html.ts";
import { configTargetOf, nameOf, readAllCodeIndex, textAt, workspaceTargetOf } from "./workspace-target.ts";

/** A search result has the path it would have in All Code, so that both are the same script everywhere. */
const RESULT_SCHEME = "argano-bml-result";
const results = new Map<string, BmlSearchResult>();

export interface DetailsTarget {
  /** The path of a file, or the address of a search result. */
  codePath: string;
  varName: string;
  uri: vscode.Uri;
}

export function detailsTargetOf(uri: vscode.Uri): DetailsTarget | null {
  if ((uri.scheme !== "file" && uri.scheme !== RESULT_SCHEME) || !isBmlPath(uri.fsPath)) return null;
  const script = workspaceScriptOf(uri.fsPath);
  return script === null ? null : { codePath: uri.scheme === "file" ? uri.fsPath : uri.toString(), varName: nameOf(script.segments), uri };
}

const openScript = (uri: vscode.Uri): Thenable<unknown> => vscode.commands.executeCommand("argano.bml.openExplorerScript", uri);

/** The address of the server's version of a result, which is only in memory. */
function serverVersion(root: string, result: BmlSearchResult): vscode.Uri {
  const uri = vscode.Uri.file(pathIn("allCode", { root, segments: result.segments })).with({ scheme: RESULT_SCHEME });
  results.set(uri.toString(), result);
  changedResults.fire(uri);
  return uri;
}

/** The server's version: the file of All Code when that is the same, else a read-only document. */
export function searchResultUri(root: string, found: BmlSearchResult): vscode.Uri {
  const result = new ResultVersions(root).located(found);
  const file = vscode.Uri.file(pathIn("allCode", { root, segments: result.segments }));
  return textAt(file.fsPath) === result.code ? file : serverVersion(root, result);
}

export async function openSearchResult(root: string, found: BmlSearchResult): Promise<void> {
  await openScript(searchResultUri(root, found));
}

/** The server's version on the left, the one on this computer on the right. */
export async function compareSearchResult(root: string, found: BmlSearchResult, local: LocalVersion): Promise<void> {
  const uri = serverVersion(root, new ResultVersions(root).located(found));
  await vscode.commands.executeCommand("vscode.diff", uri, vscode.Uri.file(local.path), `${found.name}: CPQ server ↔ This computer`);
}

/** The downloaded library of a script in the panel; a search result has its code only in memory. */
function libraryOfTarget({ uri }: DetailsTarget, script: WorkspaceScript): string | null {
  const result = results.get(uri.toString());
  return downloadedLibraryOf(script, result === undefined ? {} : { code: result.code, location: result.location });
}

const changedResults = new vscode.EventEmitter<vscode.Uri>();

/** Makes a copy of the server's version in the Open Workspace, or opens the user's version when there is one. */
export async function editSearchResult(root: string, found: BmlSearchResult, output: vscode.OutputChannel): Promise<void> {
  const versions = new ResultVersions(root);
  const local = versions.localOf(found);
  if (local !== null && local.kind !== "allCode") return void (await openScript(vscode.Uri.file(local.path)));
  const { segments, code, location, added, modified } = versions.located(found);
  await editWithRule({ root, segments, code, location, added, modified }, true, output);
}

/** Copies the script and, when the user wants that, the rest of its rule. Opens only the script. */
async function editWithRule(source: CopySource, isSearchResult: boolean, output: vscode.OutputChannel): Promise<void> {
  const others = await askForRule(source.root, source.segments, isSearchResult);
  if (others === null) return;
  const isThere = existsSync(pathIn("openWorkspace", { root: source.root, segments: [...source.segments] }));
  const path = await copyToOpenWorkspace(source, output);
  if (others.length > 0) {
    const { copied, kept, missing } = await copyScripts(source.root, others, output);
    sayCopied({ copied: copied + (isThere ? 0 : 1), kept: kept + (isThere ? 1 : 0), missing });
  } else if (isSearchResult) sayRuleIsUnknown(source.root, source.segments);
  await openScript(vscode.Uri.file(path));
}

/** "Edit Rule in Open Workspace" on the folder of a rule in All Code. Opens its first script. */
export async function editRule(root: string, scripts: readonly string[][], output: vscode.OutputChannel): Promise<void> {
  try {
    sayCopied(await copyScripts(root, scripts, output));
    const first = scripts.map((segments) => pathIn("openWorkspace", { root, segments })).find((path) => existsSync(path));
    if (first !== undefined) await openScript(vscode.Uri.file(first));
  } catch (error) {
    log(output, "A rule could not be copied to the Open Workspace", error);
    void showErrorMessage(`The rule could not be copied: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function registerSearchResults(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    changedResults,
    vscode.workspace.registerTextDocumentContentProvider(RESULT_SCHEME, { onDidChange: changedResults.event, provideTextDocumentContent: (uri) => results.get(uri.toString())?.code ?? "" }),
  );
}

const codeOf = async ({ uri }: DetailsTarget): Promise<string> => (await vscode.workspace.openTextDocument(uri)).getText();

function originOf({ uri }: DetailsTarget): ScriptOrigin {
  const script = workspaceScriptOf(uri.fsPath);
  const known = results.get(uri.toString()) ?? (script === null ? undefined : readAllCodeIndex(script.root).files.get(script.segments.join("/")));
  return known ?? { location: "", added: "", modified: "" };
}

function detailsOf(target: DetailsTarget): ScriptDetails | null {
  const script = workspaceScriptOf(target.uri.fsPath);
  if (script === null) return null;
  const chosen = chosenTypeOf(script);
  const ofPath = categoryOfFile(script.segments).scriptType;
  const category = categoryOfFile(script.segments, chosen);
  const place = titleOfPlace(category.place, script.segments, readAllCodeIndex(script.root).processes, productNamesOf(script.root));
  const shared = { name: target.varName, category: { ...category, place }, cpqType: chosen === null || ofPath === null ? null : typeLabel(ofPath) };
  if (script.area === "openWorkspace") {
    const copy = readCopy(target.uri.fsPath);
    const isInCpq = copy !== null || existsSync(pathIn("allCode", script));
    // A script that the user wrote here can have the name of a rule of CPQ, and is not a part of it.
    return { ...shared, origin: copy?.origin ?? originOf(target), status: { kind: "copy", state: copy?.state ?? null, isInCpq }, restOfRule: isInCpq ? restOfRule(script.root, script.segments).length : 0 };
  }
  const hasCopy = existsSync(pathIn("openWorkspace", script));
  const next = hasCopy ? "openCopy" : libraryOfTarget(target, script) !== null ? "openLibrary" : "edit";
  return { ...shared, origin: originOf(target), status: { kind: "readOnly", next }, restOfRule: next === "openCopy" ? restOfRule(script.root, script.segments).length : 0 };
}

export async function buildDetailsTab(target: DetailsTarget, output: vscode.OutputChannel, deps: ServerLinkDeps): Promise<MetadataTab> {
  const path = target.uri.fsPath;
  const details = detailsOf(target);
  if (details === null) throw new Error(`${path} is not a script of the Global BML Workspace`);
  const script = workspaceTargetOf(path);
  // Only a copy can have its metadata changed.
  const editable = details.status.kind === "copy" ? (script ?? configTargetOf(path)) : null;
  if (editable !== null) return buildMetadataTab(editable, output, deps.service, detailsHtml(details));
  const code = await codeOf(target);
  const lists = script === null ? null : await metadataFor(script, code, output);
  const isConfiguration = details.category.category === "Configuration";
  return {
    html: detailsTabHtml({
      details,
      metadata: script === null || lists === null ? null : { meta: lists.meta, hint: attributesHint(details.category, script.process, lists.attributesKnown) },
      configLists: isConfiguration ? readOnlyListsHtml(await loadConfigModel(path, code, configMeta(code, target.varName, null), code)) : "",
      description: details.status.kind === "copy" ? descriptionOf(path) : "",
    }),
  };
}

/** The downloaded library of a script on disk that is a library too; undefined for every other script, null when it is not downloaded. */
export function libraryPathOf(target: DetailsTarget): string | null | undefined {
  const script = target.uri.scheme === "file" ? workspaceScriptOf(target.uri.fsPath) : null;
  return script !== null && categoryOfFile(script.segments).isLibrary ? libraryOfTarget(target, script) : undefined;
}

export function buildCpqPlace(target: DetailsTarget): string {
  const details = detailsOf(target);
  return details === null ? "" : cpqPlaceHtml(details);
}

export function buildWorkspaceVersions(target: DetailsTarget, code: string): string {
  const script = workspaceScriptOf(target.uri.fsPath);
  const lines = countLines(code).total;
  if (script?.area !== "openWorkspace") return workspaceVersionsHtml({ cpq: { modified: originOf(target).modified, lines }, own: null });
  const copy = readCopy(target.uri.fsPath);
  if (copy === null) return workspaceVersionsHtml({ cpq: null, own: { lines, change: null, changedInCpq: false } });
  const { origin, latest, state } = copy;
  const theirs = cpqVersion(origin, latest);
  const { modified } = state.changedInCpq ? originOf(target) : origin;
  return workspaceVersionsHtml({ cpq: { modified, lines: countLines(theirs).total }, own: { lines, change: diffCounts(diffLines(theirs, code)), changedInCpq: state.changedInCpq } });
}

/** The action of a click in the details, or null for every other message. */
export function detailsActionOf(message: unknown): DetailsAction | null {
  const { type, action } = (message ?? {}) as { type?: unknown; action?: unknown };
  return type === "details" ? (DETAILS_ACTIONS.find((known) => known === action) ?? null) : null;
}

async function run(target: DetailsTarget, action: DetailsAction, output: vscode.OutputChannel): Promise<void> {
  const path = target.uri.fsPath;
  const script = workspaceScriptOf(path);
  if (script === null) return;
  switch (action) {
    case "copy":
      await vscode.env.clipboard.writeText(await codeOf(target));
      return void vscode.window.setStatusBarMessage(`BML of ${target.varName} copied`, 3000);
    case "edit":
      return editWithRule({ root: script.root, segments: script.segments, code: await codeOf(target), ...pickOrigin(originOf(target)) }, results.has(target.uri.toString()), output);
    case "copyRest":
      return sayCopied(await copyScripts(script.root, restOfRule(script.root, script.segments), output));
    case "openCopy":
      return void (await openScript(vscode.Uri.file(pathIn("openWorkspace", script))));
    case "openLibrary": {
      const library = libraryOfTarget(target, script);
      return library === null ? undefined : void (await openScript(vscode.Uri.file(library)));
    }
    case "showChanges":
      return showChanges(path);
    case "reset": {
      const detail = `Your changes in this copy are lost.${existsSync(metaPathOf(path)) ? " Its metadata is made again from the code; your description and the names that you added stay." : ""}`;
      const choice = await showWarningMessage(`Reset ${target.varName} to its CPQ version?`, { modal: true, detail }, "Reset");
      return choice === "Reset" ? resetCopy(path, output) : undefined;
    }
    case "review":
      return void (await vscode.commands.executeCommand("argano.bml.reviewScript", target.uri));
    case "document":
      return void (await vscode.commands.executeCommand("argano.bml.createDeveloperDocument", target.uri));
    case "changeType":
      return changeScriptType(path);
    case "describe":
      return void (await vscode.commands.executeCommand("argano.bml.describeCopy", target.uri));
  }
}

const pickOrigin = ({ location, added, modified }: ScriptOrigin): ScriptOrigin => ({ location, added, modified });

export async function runDetailsAction(target: DetailsTarget, action: DetailsAction, output: vscode.OutputChannel): Promise<void> {
  try {
    await run(target, action, output);
  } catch (error) {
    log(output, `${action} for ${target.codePath} failed`, error);
    void showErrorMessage(`This did not work: ${error instanceof Error ? error.message : String(error)}`);
  }
}
