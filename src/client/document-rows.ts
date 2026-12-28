// The developer documents of an environment: the rows of the CPQ Explorer, and the way back from a document to its script.

import { readdirSync } from "node:fs";
import type { Dirent } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import { DOCUMENT_FOLDER, normalizePath } from "../shared/pathing.ts";
import { documentPathOf, showDocumentPreview } from "./commands/developer-document.ts";
import { openPanelTab } from "./panel-link.ts";

export interface DocumentFile {
  path: string;
  /** The file name without its ending. */
  title: string;
  /** Null for a Util library, whose document is not in the folder of a process. */
  process: string | null;
}

function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return []; // No document was made yet, or the folder was deleted a moment ago.
  }
}

const filesIn = (folder: string, process: string | null): DocumentFile[] =>
  entriesOf(folder)
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name))
    .map(({ name }) => ({ path: join(folder, name), title: name.replace(/\.md$/i, ""), process }));

/** `isShown` leaves out the documents of processes that are not selected. */
export function documentsIn(envPath: string, isShown: (process: string) => boolean): DocumentFile[] {
  const root = join(envPath, DOCUMENT_FOLDER);
  const ofProcesses = entriesOf(root)
    .filter((entry) => entry.isDirectory() && isShown(entry.name))
    .flatMap(({ name }) => filesIn(join(root, name), name));
  return [...filesIn(root, null), ...ofProcesses].sort((a, b) => a.title.localeCompare(b.title));
}

/** A download comes first, then a copy that the user can change, then All Code. */
const rank = (path: string): number => ["openWorkspace", "allCode"].indexOf(workspaceScriptOf(path)?.area ?? "") + 1;

/** The script a document is about, or null when it is not on this computer any more. Only names are looked at. */
async function scriptOfDocument(path: string): Promise<vscode.Uri | null> {
  const [envRoot] = normalizePath(path).split(`/${DOCUMENT_FOLDER}/`);
  const title = basename(path).toLowerCase();
  const wanted = normalizePath(path).toLowerCase();
  // Null and not undefined: the setting files.exclude can hide All Code.
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(vscode.Uri.file(envRoot), "**/*.bml"), null);
  const isAbout = ({ fsPath }: vscode.Uri): boolean => {
    // The name of a document starts with that of its script, also when it was cut. Working out the place for every script would take long.
    if (!title.startsWith(basename(fsPath).replace(/\.bml$/i, "").slice(0, 60).toLowerCase())) return false;
    const place = documentPathOf(fsPath);
    return place !== null && normalizePath(place).toLowerCase() === wanted;
  };
  return files.filter(isAbout).sort((a, b) => rank(a.fsPath) - rank(b.fsPath))[0] ?? null;
}

/** Shows the document in the Script panel, beside its script, where it can be saved as a PDF and made again. */
export async function openDeveloperDocument({ path }: { path?: string }): Promise<void> {
  if (path === undefined) return;
  const script = await scriptOfDocument(path);
  await (script === null ? showDocumentPreview(path) : openPanelTab(script, "document"));
}
