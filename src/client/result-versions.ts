// The versions of a BML Search result: the one CPQ returned and the one on this computer. Reads files only.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { diskName } from "../shared/all-code.ts";
import type { ScriptOrigin } from "../shared/all-code.ts";
import { isDeletedScript, LIBRARY_FOLDER, UTIL_LIBRARY } from "../shared/all-code-tree.ts";
import { countLines } from "../shared/script-size.ts";
import { describeLocation, placeOfResult } from "../shared/bml-search.ts";
import type { BmlSearchResult, KnownScript, LocalVersion } from "../shared/bml-search.ts";
import { isSameCode } from "../shared/library-match.ts";
import { pathIn } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import { isProcessSelected } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { isExcludedScript } from "../shared/server-scripts.ts";
import { processFolders } from "./commands/pick-process.ts";
import { downloadedLibraryOf, downloadedMatchOf, readOnce } from "./local-libraries.ts";
import { scriptFilesIn } from "./open-workspace.ts";
import { nameOf, readAllCodeIndex, readOrigin, textAt } from "./workspace-target.ts";

/** Files read before the editor gets time for other work. */
const FILES_PER_TURN = 200;
const NO_ORIGIN: ScriptOrigin = { location: "", added: "", modified: "" };

type LocalScript = Omit<BmlSearchResult, "code" | "onlyLocal"> & { local: LocalVersion };

/** For one task only, such as drawing a page: it reads each folder once and does not see a later change. */
export class ResultVersions {
  private readonly root: string;
  private readonly read = readOnce();
  private readonly byLocation = new Map<string, string[]>();
  private readonly copies = new Map<string, string[][]>();

  constructor(root: string) {
    this.root = root;
    for (const [file, { location }] of readAllCodeIndex(root).files) {
      const same = this.byLocation.get(location);
      if (same === undefined) this.byLocation.set(location, [file]);
      else same.push(file);
    }
  }

  private at(area: "allCode" | "openWorkspace", segments: readonly string[]): string {
    return pathIn(area, { root: this.root, segments: [...segments] });
  }

  private copiesIn(folder: string): string[][] {
    const known = this.copies.get(folder) ?? scriptFilesIn(folder);
    this.copies.set(folder, known);
    return known;
  }

  /** The result with the folders and file of the same script on disk. */
  located(result: BmlSearchResult): BmlSearchResult {
    if (result.onlyLocal !== undefined) return result;
    const { files } = readAllCodeIndex(this.root);
    const known: KnownScript[] = (this.byLocation.get(result.location) ?? []).map((file) => {
      const segments = file.split("/");
      return { segments, location: result.location, added: files.get(file)?.added ?? "", code: textAt(this.at("allCode", segments)) };
    });
    // A download before 0.1.109 has no index.
    const guessed = files.has(result.segments.join("/")) ? null : textAt(this.at("allCode", result.segments));
    if (guessed !== null) known.push({ segments: result.segments, location: result.location, added: "", code: guessed });
    const folders = result.segments.slice(0, -1);
    const copies = dirname(this.at("openWorkspace", result.segments));
    for (const file of this.copiesIn(copies)) {
      const origin = readOrigin(join(copies, ...file));
      if (origin !== null) known.push({ segments: [...folders, ...file], location: origin.location, added: origin.added, code: origin.code });
    }
    return { ...result, segments: placeOfResult(result, known, (segments) => existsSync(this.at("allCode", segments)) || existsSync(this.at("openWorkspace", segments))) };
  }

  /** Null when the script is not on this computer, or when it is not certain which library it is. */
  localOf(result: BmlSearchResult): LocalVersion | null {
    if (result.onlyLocal !== undefined) return result.onlyLocal;
    const { segments, code, location } = this.located(result);
    const version = (kind: LocalVersion["kind"], path: string): LocalVersion => {
      const text = textAt(path) ?? "";
      return isSameCode(text, code) ? { kind, path, isSame: true } : { kind, path, isSame: false, size: countLines(text) };
    };
    const copy = this.at("openWorkspace", segments);
    if (existsSync(copy)) return version("copy", copy);
    const { path: library, isUncertain } = downloadedMatchOf({ area: "allCode", root: this.root, segments }, { code, location, read: this.read });
    if (library !== null) return version("library", library);
    const file = this.at("allCode", segments);
    return existsSync(file) ? { ...version("allCode", file), ...(isUncertain && { isUncertain }) } : null;
  }

  /** Every script on this computer once, as the version that counts. */
  private localScripts(selected: SelectedProcesses): LocalScript[] {
    const { root, read } = this;
    const { files, processes } = readAllCodeIndex(root);
    const found: LocalScript[] = [];
    const add = (kind: LocalVersion["kind"], path: string, segments: string[], { location, added, modified }: ScriptOrigin): void => {
      // The folders say the same as the location, for a script that CPQ gave none.
      const shape = describeLocation(location || [...segments.slice(0, -1), nameOf(segments)].join(" : "));
      found.push({ ...shape, location, added, modified, segments, local: { kind, path, isSame: null } });
    };
    // A copy counts instead of the files it was made from.
    const replaced = new Set<string>();
    for (const segments of scriptFilesIn(join(root, OPEN_WORKSPACE_FOLDER))) {
      const path = this.at("openWorkspace", segments);
      const origin = readOrigin(path);
      add("copy", path, segments, origin ?? files.get(segments.join("/")) ?? NO_ORIGIN);
      replaced.add(this.at("allCode", segments).toLowerCase());
      const library = downloadedLibraryOf({ area: "openWorkspace", root, segments }, { code: origin?.code, location: origin?.location, read });
      if (library !== null) replaced.add(library.toLowerCase());
    }
    const addLibraries = (process: string | null, folders: string[]): void => {
      for (const { path, name } of read(root, process)) {
        if (!replaced.has(path.toLowerCase())) add("library", path, [...folders, `${diskName(name)}.bml`], NO_ORIGIN);
      }
    };
    addLibraries(null, [UTIL_LIBRARY]);
    const cpqNames = new Map([...processes].map(([name, varName]) => [varName.toLowerCase(), name]));
    for (const process of processFolders(root).filter((name) => isProcessSelected(name, selected))) {
      addLibraries(process, [LIBRARY_FOLDER, diskName(cpqNames.get(process.toLowerCase()) ?? process), "Transaction"]);
    }
    for (const segments of scriptFilesIn(join(root, ALL_CODE_FOLDER))) {
      const path = this.at("allCode", segments);
      if (replaced.has(path.toLowerCase()) || isDeletedScript(segments) || isExcludedScript(segments, processes, selected)) continue;
      const origin = files.get(segments.join("/")) ?? NO_ORIGIN;
      if (downloadedLibraryOf({ area: "allCode", root, segments }, { location: origin.location, read }) === null) add("allCode", path, segments, origin);
    }
    return found;
  }

  /** The scripts on this computer with the text, without those that the server returned. */
  async searchLocal(isMatch: (code: string, name: string) => boolean, onServer: readonly BmlSearchResult[], selected: SelectedProcesses, signal: AbortSignal): Promise<BmlSearchResult[]> {
    const returned = new Set(onServer.map((result) => this.localOf(result)?.path.toLowerCase()));
    const results: BmlSearchResult[] = [];
    let count = 0;
    for (const { local, ...script } of this.localScripts(selected)) {
      if (++count % FILES_PER_TURN === 0) {
        await new Promise((resume) => setImmediate(resume));
        signal.throwIfAborted();
      }
      if (returned.has(local.path.toLowerCase())) continue;
      const code = textAt(local.path);
      if (code !== null && isMatch(code, script.name)) results.push({ ...script, code, onlyLocal: local });
    }
    return results;
  }
}
