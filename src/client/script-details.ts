// The details of a script in All Code, the Open Workspace or a BML Search: what the panel on the right shows, and what its
// buttons do. A search result opens as a read-only document that is only in memory.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import type { ScriptOrigin } from "../shared/all-code.ts";
import { placeOfResult } from "../shared/bml-search.ts";
import type { BmlSearchResult, KnownScript } from "../shared/bml-search.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { categoryOfFile, pathIn, workspaceScriptOf } from "../shared/open-workspace.ts";
import { typeLabel } from "../shared/script-types.ts";
import { changeScriptType, chosenTypeOf } from "./script-type-commands.ts";
import { log, metaPathOf } from "./files.ts";
import { buildMetadataView } from "./metadata-form.ts";
import { copyToOpenWorkspace, descriptionOf, downloadedLibraryOf, metadataFor, readCopy, resetCopy, scriptFilesIn, showChanges } from "./open-workspace.ts";
import type { ServerLinkDeps } from "./server-link.ts";
import { attributesHint, DETAILS_ACTIONS, detailsHtml, scriptDetailsHtml } from "./webviews/script-details-html.ts";
import type { DetailsAction, ScriptDetails } from "./webviews/script-details-html.ts";
import type { MetadataView } from "./webviews/metadata-presenter.ts";
import { nameOf, readAllCodeIndex, readOrigin, textAt, workspaceTargetOf } from "./workspace-target.ts";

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

/** The result with the folders and file of the same script on disk. */
function located(root: string, result: BmlSearchResult): BmlSearchResult {
  const { files } = readAllCodeIndex(root);
  const inAllCode = (segments: readonly string[]): string => pathIn("allCode", { root, segments: [...segments] });
  const asCopy = (segments: readonly string[]): string => pathIn("openWorkspace", { root, segments: [...segments] });
  const known: KnownScript[] = [...files]
    .filter(([, origin]) => origin.location === result.location)
    .map(([file, { location, added }]) => ({ segments: file.split("/"), location, added, code: textAt(inAllCode(file.split("/"))) }));
  // A download before 0.1.109 has no index.
  const guessed = textAt(inAllCode(result.segments));
  if (guessed !== null && !files.has(result.segments.join("/"))) known.push({ segments: result.segments, location: result.location, added: "", code: guessed });
  const folders = result.segments.slice(0, -1);
  const copies = dirname(asCopy(result.segments));
  for (const file of existsSync(copies) ? scriptFilesIn(copies) : []) {
    const origin = readOrigin(join(copies, ...file));
    if (origin !== null) known.push({ segments: [...folders, ...file], location: origin.location, added: origin.added, code: origin.code });
  }
  return { ...result, segments: placeOfResult(result, known, (segments) => existsSync(inAllCode(segments)) || existsSync(asCopy(segments))) };
}

/** The downloaded library that a result is; the results page offers it in place of a copy. */
export const libraryOfResult = (root: string, { segments }: BmlSearchResult): string | null => downloadedLibraryOf({ area: "allCode", root, segments });

export async function openSearchResult(root: string, found: BmlSearchResult): Promise<void> {
  const result = located(root, found);
  const file = vscode.Uri.file(pathIn("allCode", { root, segments: result.segments }));
  if (textAt(file.fsPath) === result.code) return void (await openScript(file));
  const uri = file.with({ scheme: RESULT_SCHEME });
  results.set(uri.toString(), result);
  changedResults.fire(uri);
  await openScript(uri);
}

const changedResults = new vscode.EventEmitter<vscode.Uri>();

export async function editSearchResult(root: string, result: BmlSearchResult, output: vscode.OutputChannel): Promise<void> {
  const { segments, code, location, added, modified } = located(root, result);
  const library = existsSync(pathIn("openWorkspace", { root, segments })) ? null : libraryOfResult(root, result);
  if (library !== null) return void (await openScript(vscode.Uri.file(library)));
  await openScript(vscode.Uri.file(await copyToOpenWorkspace({ root, segments, code, location, added, modified }, output)));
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
  const shared = { name: target.varName, category: categoryOfFile(script.segments, chosen), cpqType: chosen === null || ofPath === null ? null : typeLabel(ofPath) };
  if (script.area === "openWorkspace") {
    const copy = readCopy(target.uri.fsPath);
    return { ...shared, origin: copy?.origin ?? originOf(target), status: { kind: "copy", state: copy?.state ?? null, isInCpq: copy !== null || existsSync(pathIn("allCode", script)) } };
  }
  const hasCopy = existsSync(pathIn("openWorkspace", script));
  const next = hasCopy ? "openCopy" : downloadedLibraryOf(script) !== null ? "openLibrary" : "edit";
  return { ...shared, origin: originOf(target), status: { kind: "readOnly", next } };
}

export async function buildDetailsView(target: DetailsTarget, webview: vscode.Webview, output: vscode.OutputChannel, deps: ServerLinkDeps): Promise<MetadataView> {
  const path = target.uri.fsPath;
  const details = detailsOf(target);
  if (details === null) throw new Error(`${path} is not a script of the Global BML Workspace`);
  const script = workspaceTargetOf(path);
  // Only a copy can have its metadata changed.
  if (script !== null && details.status.kind === "copy") return buildMetadataView(script, webview, output, deps, detailsHtml(details));
  const lists = script === null ? null : await metadataFor(script, await codeOf(target), output);
  return {
    html: scriptDetailsHtml({
      details,
      script: target.codePath,
      metadata: script === null || lists === null ? null : { meta: lists.meta, hint: attributesHint(details.category, script.process, lists.attributesKnown) },
      description: details.status.kind === "copy" ? descriptionOf(path) : "",
      place: deps.service.placeOf(path),
      nonce: randomBytes(16).toString("hex"),
      cspSource: webview.cspSource,
    }),
  };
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
      return void (await openScript(vscode.Uri.file(await copyToOpenWorkspace({ root: script.root, segments: script.segments, code: await codeOf(target), ...pickOrigin(originOf(target)) }, output))));
    case "openCopy":
      return void (await openScript(vscode.Uri.file(pathIn("openWorkspace", script))));
    case "openLibrary": {
      const library = downloadedLibraryOf(script);
      return library === null ? undefined : void (await openScript(vscode.Uri.file(library)));
    }
    case "showChanges":
      return showChanges(path);
    case "reset": {
      const detail = `Your changes in this copy are lost.${existsSync(metaPathOf(path)) ? " Its metadata is made again from the code; your description stays." : ""}`;
      const choice = await vscode.window.showWarningMessage(`Reset ${target.varName} to its CPQ version?`, { modal: true, detail }, "Reset");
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
    void vscode.window.showErrorMessage(`This did not work: ${error instanceof Error ? error.message : String(error)}`);
  }
}
