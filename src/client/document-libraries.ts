// What a developer document needs to know about libraries: those the script calls, and the scripts that call it.
// Nothing here sends anything; the user decides in `askForLibraries` what the model may read.

import { dirname, relative } from "node:path";
import * as vscode from "vscode";
import { libraryCalls } from "../shared/analysis.ts";
import { counted } from "../shared/counted.ts";
import { chooseCalls, libraryCodeText, linesAround } from "../shared/document-libraries.ts";
import type { CalledLibrary, RealCall, UsageFacts } from "../shared/document-libraries.ts";
import type { LibraryUsers, UsedLibrary } from "../shared/library-users.ts";
import { parseMeta } from "../shared/meta.ts";
import type { ScriptMeta } from "../shared/meta.ts";
import { parse } from "../shared/parser.ts";
import { scriptTargetOf } from "../shared/pathing.ts";
import { estimateTokens } from "../shared/script-review-prompt.ts";
import { readLiveOrDiskText } from "./commands/validate.ts";
import { showQuickPick } from "./dialogs.ts";
import { fileExists, metaPathOf } from "./files.ts";
import { readAiSummaryForTarget } from "./library-directory.ts";

const CHOICE_KEY = "argano.bml.documentLibraries";

/** A link that works from the document at `documentPath`, also with spaces and brackets in the names. */
function hrefTo(path: string, documentPath: string | null): string {
  if (documentPath === null) return vscode.Uri.file(path).toString();
  const encode = (part: string): string => encodeURIComponent(part).replace(/[()]/g, (char) => (char === "(" ? "%28" : "%29"));
  return relative(dirname(documentPath), path).split(/[\\/]/).map(encode).join("/");
}

export interface DocumentPaths {
  /** The document that is made; null when it opens unsaved. */
  own: string | null;
  /** The place of the document of another script. */
  of: (codePath: string) => string | null;
}

async function calledLibrary({ kind, name, path }: UsedLibrary, paths: DocumentPaths): Promise<CalledLibrary> {
  const fullName = `${kind}.${name}`;
  const code = path === null ? null : await readLiveOrDiskText(vscode.Uri.file(path));
  if (path === null || code === null) return { name: fullName, isHere: false, meta: null, summary: null, code: null, calls: [], documentHref: null };
  const metaText = await readLiveOrDiskText(metaPathOf(path));
  const target = scriptTargetOf(path);
  const document = paths.of(path);
  const calls = libraryCalls(parse(code).program).map((call) => `${call.kind}.${call.name}`);
  return {
    name: fullName,
    isHere: true,
    meta: metaText === null ? null : parseMeta(metaText).meta,
    summary: target === null ? null : readAiSummaryForTarget(target),
    code,
    calls: [...new Set(calls)].sort(),
    documentHref: document !== null && (await fileExists(vscode.Uri.file(document))) ? hrefTo(document, paths.own) : null,
  };
}

export const calledLibraries = (uses: readonly UsedLibrary[], paths: DocumentPaths): Promise<CalledLibrary[]> => Promise.all(uses.map((use) => calledLibrary(use, paths)));

/** The libraries as the user wants them in the document, or null to stop. Asked each time, because it decides what the document has. */
export async function askForLibraries(libraries: readonly CalledLibrary[], state: vscode.Memento): Promise<CalledLibrary[] | null> {
  // Nothing of a library that is not here can be sent or explained.
  if (!libraries.some((library) => library.isHere)) return [...libraries];
  const withoutCode = libraries.map((library) => ({ ...library, code: null }));
  const tokens = libraries.reduce((sum, { code }) => sum + (code === null ? 0 : estimateTokens(code)), 0);
  type Item = vscode.QuickPickItem & { id: string; libraries: CalledLibrary[] };
  const items: Item[] = [
    { id: "code", label: "Explain the libraries, and send their code to AI", detail: libraryCodeText(libraries, tokens), libraries: [...libraries] },
    { id: "noCode", label: "Explain the libraries without sending their code", detail: "Uses only their description, parameters and saved summary.", libraries: withoutCode },
    { id: "leaveOut", label: "Leave the libraries out", detail: "Only their names are listed.", libraries: [] },
  ];
  const last = state.get<string>(CHOICE_KEY);
  const picked = await showQuickPick([...items.filter(({ id }) => id === last), ...items.filter(({ id }) => id !== last)], {
    title: `This script calls ${counted(libraries.length, "library", "libraries")}`,
    placeHolder: "What should the document say about them?",
    ignoreFocusOut: true,
  });
  if (picked === undefined) return null;
  await state.update(CHOICE_KEY, picked.id);
  return picked.libraries;
}

/** Real calls of the library, copied from the scripts on this computer. */
export async function usageOf(name: string, meta: ScriptMeta | null, { users, hidden, rules }: LibraryUsers, documentPath: string | null): Promise<UsageFacts> {
  const calls = await Promise.all(
    chooseCalls(users).map(async ({ user, line }): Promise<RealCall | null> => {
      const code = await readLiveOrDiskText(vscode.Uri.file(user.path));
      const around = code === null ? null : linesAround(code, line);
      return around === null ? null : { name: user.name, location: user.location, href: hrefTo(user.path, documentPath), ...around };
    }),
  );
  return { name, meta, calls: calls.filter((call) => call !== null), users: users.length, hidden, areRulesMissing: rules !== "counted" };
}
