// "Compare Libraries": pairs the downloaded libraries with those of All Code and shows what is missing where. Never calls CPQ.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { isDeletedScript } from "../../shared/all-code-tree.ts";
import { environmentTitle, placeFor } from "../../shared/environment-tags.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { pairLibraries } from "../../shared/library-match.ts";
import type { LibraryPair, NamedCode } from "../../shared/library-match.ts";
import { categoryOfFile, pathIn, processVarNameOf } from "../../shared/open-workspace.ts";
import { ALL_CODE_FOLDER } from "../../shared/pathing.ts";
import { isSameProcess } from "../../shared/selected-processes.ts";
import { parseStepRunMap, STEP_RUN_STATE_KEY, stepRunKey } from "../../shared/step-run.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { cpqNameOf, readLibraries } from "../local-libraries.ts";
import type { LocalLibrary } from "../local-libraries.ts";
import { scriptFilesIn } from "../open-workspace.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { compareLibrariesHtml } from "../webviews/compare-libraries-html.ts";
import { readAllCodeIndex, textAt } from "../workspace-target.ts";
import { processOptions } from "./pick-process.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

interface AllCodeLibrary extends NamedCode {
  path: string;
  modified: string;
  /** Null for a Util library. */
  process: string | null;
}

export interface ComparedFolder {
  title: string;
  pairs: LibraryPair<LocalLibrary, AllCodeLibrary>[];
}

const librariesIn = (root: string): string[][] => scriptFilesIn(join(root, ALL_CODE_FOLDER)).filter((segments) => categoryOfFile(segments).isLibrary && !isDeletedScript(segments));

/** The CPQ names of the processes of All Code whose libraries cannot be compared, because their variable name is not known. */
export function unknownProcesses(root: string): string[] {
  const names = readAllCodeIndex(root).processes;
  const used = new Set(librariesIn(root).flatMap((segments) => categoryOfFile(segments).process ?? []));
  return [...used].filter((name) => processVarNameOf(name, names) === null).sort();
}

function allCodeLibraries(root: string): AllCodeLibrary[] {
  const { files, processes: names } = readAllCodeIndex(root);
  return librariesIn(root).flatMap((segments) => {
    const { category, process: cpqName } = categoryOfFile(segments);
    const script = { area: "allCode" as const, root, segments };
    const process = category === "Util" ? null : processVarNameOf(cpqName, names);
    // A process without a known variable name has no folder to compare with.
    if (category !== "Util" && process === null) return [];
    const { location = "", modified = "" } = files.get(segments.join("/")) ?? {};
    const path = pathIn("allCode", script);
    return [{ name: cpqNameOf(segments, location), code: textAt(path) ?? "", path, modified, process }];
  });
}

/** The Util libraries, then those of each process. */
export function compareLibraries(root: string, processes: readonly { name: string; title: string }[]): ComparedFolder[] {
  const all = allCodeLibraries(root);
  return [
    { title: "Util Libraries", pairs: pairLibraries(readLibraries(root, null), all.filter((l) => l.process === null)) },
    ...processes.map(({ name, title }) => ({ title, pairs: pairLibraries(readLibraries(root, name), all.filter((l) => l.process !== null && isSameProcess(l.process, name))) })),
  ].map(({ title, pairs }) => ({ title, pairs: pairs.sort((a, b) => nameOfPair(a).localeCompare(nameOfPair(b))) }));
}

const nameOfPair = ({ local, allCode }: LibraryPair<LocalLibrary, AllCodeLibrary>): string => local?.name ?? allCode?.name ?? "";

export interface CompareLibrariesDeps {
  service: EnvironmentService;
  statuses: Pick<ValidationTracker, "shownStatus">;
  state: Pick<vscode.Memento, "get">;
}

export async function compareLibrariesCommand({ service, statuses, state }: CompareLibrariesDeps, row?: { customerName?: string; environmentName?: string }): Promise<boolean> {
  const { customerName: customer, environmentName } = row ?? {};
  const environment = customer === undefined || environmentName === undefined ? undefined : service.findEnvironment(customer, environmentName)?.environment;
  const root = customer === undefined || environmentName === undefined ? null : service.environmentFolder(customer, environmentName);
  if (customer === undefined || environment === undefined || root === null || !existsSync(join(root, ALL_CODE_FOLDER))) {
    void vscode.window.showInformationMessage("Right-click All Code in the CPQ Explorer to compare its libraries with the download.");
    return false;
  }
  const titleOf = (name: string): string => service.processTitle(customer, environment.name, name);
  const folders = compareLibraries(root, processOptions(root, environment, titleOf).map(({ name, label }) => ({ name, title: label })));
  const places = await Promise.all(
    folders.map(async ({ title, pairs }) => ({
      title,
      libraries: await Promise.all(
        pairs.map(async (pair) => ({
          state: pair.state,
          cpqName: nameOfPair(pair),
          variableName: pair.local?.variableName ?? null,
          status: pair.local === null ? "" : ((await statuses.shownStatus(pair.local.path))?.words ?? ""),
          modified: pair.allCode?.modified ?? "",
        })),
      ),
    })),
  );
  const runs = parseStepRunMap(state.get(STEP_RUN_STATE_KEY));
  const when = (step: string): string => {
    const endedAt = runs[stepRunKey(customer, environment.name, step)]?.endedAt;
    return endedAt === undefined ? "date not known" : new Date(endedAt).toLocaleString();
  };
  const place: EnvironmentPlace = placeFor(customer, environment);
  const panel = vscode.window.createWebviewPanel("argano.bml.compareLibraries", `Compare Libraries: ${environmentTitle(environment)}`, vscode.ViewColumn.Active, PAGE_OPTIONS);
  panel.webview.onDidReceiveMessage(async ({ type, key }: { type?: unknown; key?: unknown }) => {
    const [folder, index] = String(key).split("/").map(Number);
    const pair = folders[folder]?.pairs[index];
    const path = pair?.local?.path ?? pair?.allCode?.path;
    if (pair === undefined || path === undefined) return;
    if (type === "open") return void (await vscode.commands.executeCommand("argano.bml.openInExplorer", vscode.Uri.file(path)));
    if (type !== "compare" || pair.local === null || pair.allCode === null) return;
    await vscode.commands.executeCommand("vscode.diff", vscode.Uri.file(pair.allCode.path), vscode.Uri.file(pair.local.path), `${pair.local.name}: All Code ↔ This computer`);
  });
  panel.webview.html = compareLibrariesHtml({
    place,
    places,
    unknownProcesses: unknownProcesses(root),
    downloaded: when("downloadEnvironment"),
    gotAllCode: when("getAllCode"),
    nonce: randomBytes(16).toString("hex"),
    cspSource: panel.webview.cspSource,
  });
  return true;
}
