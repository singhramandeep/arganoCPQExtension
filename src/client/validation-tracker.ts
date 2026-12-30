// Stores the Script status on this computer (workspaceState) and shows it as marks and colours on files and tabs, and in the first line's lens.

import { readFile, stat } from "node:fs/promises";
import * as vscode from "vscode";
import { environmentTitle } from "../shared/environment-tags.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";
import type { LibraryText } from "../shared/latest-library.ts";
import { normalizePath } from "../shared/pathing.ts";
import { afterDownload, afterMissingFromDownload, afterResult, isUndeployed, migrateRecord, presentStatus, scriptHashes, scriptStatus, serverPresence, STATUS_THEME_COLORS, validationStatusOf } from "../shared/script-status.ts";
import type { ActionResult, FileValidationStatus, ScriptRecord, ScriptStatus, ServerPresence, StatusColor, StatusPresentation } from "../shared/script-status.ts";
import { processOfPath } from "../shared/selected-processes.ts";
import { cpqRelativePath, environmentRootOf } from "../shared/validate.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { metaPathOf } from "./files.ts";

const STORAGE_KEY = "argano.bml.validationRecords";
const DOWNLOADED_KEY = "argano.bml.downloadedEnvironments";
/** How long to trust which environment a folder belongs to: long enough for one refresh of the Explorer. */
const FOLDER_CACHE_MS = 2000;

export function statusThemeColor(color: StatusColor): vscode.ThemeColor {
  return new vscode.ThemeColor(STATUS_THEME_COLORS[color]);
}

/** One script's status, ready to show. */
export interface ShownStatus extends StatusPresentation {
  undeployed: boolean;
}

/** What a server action answered for the exact text that was sent. */
export interface SentResult extends Omit<ActionResult, "hashes" | "at"> {
  bmlPath: string;
  bmlText: string;
  metaText: string | null;
}

function openDocument(path: string): vscode.TextDocument | undefined {
  const key = normalizePath(path);
  return vscode.workspace.textDocuments.find((doc) => normalizePath(doc.uri.fsPath) === key);
}

function bmlPathFor(filePath: string): string | null {
  if (isBmlPath(filePath)) return filePath;
  if (isMetaPath(filePath)) return `${filePath.slice(0, -"-meta.json".length)}.bml`;
  return null;
}

async function diskText(path: string): Promise<string | null> {
  try {
    return new TextDecoder().decode(await readFile(path));
  } catch {
    return null;
  }
}

/** Changes when the file on disk changes; "none" when it is missing. */
async function diskStamp(path: string): Promise<string> {
  try {
    const { mtimeMs, size } = await stat(path);
    return `${mtimeMs}:${size}`;
  } catch {
    return "none";
  }
}

export class ValidationTracker implements vscode.FileDecorationProvider, vscode.CodeLensProvider, vscode.Disposable {
  private readonly decorationEmitter = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
  private readonly codeLensEmitter = new vscode.EventEmitter<void>();
  private readonly recordEmitter = new vscode.EventEmitter<void>();
  private readonly records = new Map<string, ScriptRecord>();
  /** Environment folders whose code was downloaded on this computer. */
  private readonly downloadedRoots = new Set<string>();
  /** Hashes of files on disk, so the Explorer does not read every script again on each refresh. */
  private readonly diskHashes = new Map<string, { stamp: string; hashes: string[] }>();
  /** Reading the settings and environment markers again for every script makes a large Explorer slow. */
  private readonly folders = new Map<string, { until: number; known: boolean; unselected: boolean }>();
  private readonly state: vscode.Memento;
  private readonly service: Pick<EnvironmentService, "detect" | "isUnselected">;

  readonly onDidChangeFileDecorations = this.decorationEmitter.event;
  /** A download, Validate, Save or Deploy changed the stored status. It never fires while the user types. */
  readonly onDidChangeRecords = this.recordEmitter.event;
  readonly onDidChangeCodeLenses = this.codeLensEmitter.event;

  constructor(workspaceState: vscode.Memento, service: Pick<EnvironmentService, "detect" | "isUnselected">) {
    this.state = workspaceState;
    this.service = service;
    for (const root of workspaceState.get<string[]>(DOWNLOADED_KEY, [])) this.downloadedRoots.add(root);
    for (const [path, value] of Object.entries(workspaceState.get<Record<string, unknown>>(STORAGE_KEY, {}))) {
      const record = migrateRecord(value);
      if (record !== undefined) this.setRecord(path, record);
    }
  }

  /** The scripts below a folder that CPQ is known to have, as normalized paths; not those of processes that are not selected. */
  scriptsFromCpq(environmentRoot: string): string[] {
    const root = `${normalizePath(environmentRoot)}/`;
    return [...this.records].filter(([path, { server, saved }]) => path.startsWith(root) && (server ?? saved) !== undefined && !this.folderOf(path).unselected).map(([path]) => path);
  }

  /** Records a download of a whole environment; `items` are all scripts it has. A null `text`: nothing new is known, so its status stays. */
  async recordDownloadedBatch(environmentRoot: string, items: readonly { bmlPath: string; text: LibraryText | null }[], envName: string): Promise<void> {
    const at = new Date().toISOString();
    const root = normalizePath(environmentRoot);
    const downloaded = new Set(items.map((item) => normalizePath(item.bmlPath)));
    for (const [key, record] of this.records) {
      if (key.startsWith(`${root}/`) && !downloaded.has(key) && !this.folderOf(key).unselected) this.records.set(key, afterMissingFromDownload(record));
    }
    for (const { bmlPath, text } of items) {
      if (text === null) continue;
      // A local Meta file that the download does not have stays on disk, so it belongs to the text that is now there.
      const meta = text.meta ?? (await diskText(metaPathOf(bmlPath)));
      this.setRecord(normalizePath(bmlPath), afterDownload(scriptHashes(text.bml, meta)[0], at, envName));
    }
    this.downloadedRoots.add(root);
    await this.store();
    // All files: a download also changes what a script without a record means.
    this.recordEmitter.fire();
    this.notifyAllChanged();
  }

  /** Records that one script was fetched; `text` is null when CPQ no longer has it. It says nothing about the other scripts. */
  async recordDownloadedScript(bmlPath: string, text: LibraryText | null, envName: string): Promise<void> {
    const key = normalizePath(bmlPath);
    const known = this.records.get(key);
    if (text !== null) {
      const meta = text.meta ?? (await diskText(metaPathOf(bmlPath)));
      this.setRecord(key, afterDownload(scriptHashes(text.bml, meta)[0], new Date().toISOString(), envName, !this.isDownloaded(bmlPath)));
    } else if (known !== undefined) this.records.set(key, afterMissingFromDownload(known));
    await this.store();
    this.recordEmitter.fire();
    this.notifyFileChanged(bmlPath);
  }

  async recordResult(sent: SentResult): Promise<void> {
    const { bmlPath, bmlText, metaText, ...result } = sent;
    const key = normalizePath(bmlPath);
    this.setRecord(key, afterResult(this.records.get(key), { ...result, hashes: scriptHashes(bmlText, metaText), at: new Date().toISOString() }));
    await this.store();
    this.recordEmitter.fire();
    this.notifyFileChanged(bmlPath);
  }

  notifyAllChanged(): void {
    this.folders.clear();
    this.decorationEmitter.fire(undefined);
    this.codeLensEmitter.fire();
  }

  notifyFileChanged(filePath: string): void {
    const targetBml = bmlPathFor(filePath);
    if (targetBml === null) return;
    this.decorationEmitter.fire(vscode.Uri.file(targetBml));
    this.codeLensEmitter.fire();
  }

  async statusForPath(bmlPath: string): Promise<FileValidationStatus> {
    const record = this.records.get(normalizePath(bmlPath));
    const status = await this.statusOf(bmlPath, record);
    return status === null ? "unknown" : validationStatusOf(status, record);
  }

  /** Whether the script, unsaved typing included, differs from what CPQ is known to have. True as well when that is not known. */
  async hasLocalChanges(bmlPath: string): Promise<boolean> {
    const status = await this.statusOf(bmlPath, this.records.get(normalizePath(bmlPath)));
    return status !== null && !status.onServer;
  }

  /** Whether the CPQ of the script's own environment is known to have exactly this text, whatever an editor shows. */
  isKnownOnCpq(bmlPath: string, { bml, meta }: LibraryText): boolean {
    const record = this.records.get(normalizePath(bmlPath));
    // While its environment was not in the settings, the user could send it to another one.
    if (record === undefined || record.envName !== this.service.detect(bmlPath)?.environment.name) return false;
    return scriptStatus(record, scriptHashes(bml, meta), this.isDownloaded(bmlPath)).onServer;
  }

  /** Whether CPQ has this script, from what this computer downloaded and sent. */
  serverPresenceOf(bmlPath: string): ServerPresence {
    return serverPresence(this.records.get(normalizePath(bmlPath)), this.isDownloaded(bmlPath));
  }

  /** The status to show for a script, or null for a file that has none: outside an environment, or of a process that is not selected. */
  async shownStatus(bmlPath: string): Promise<ShownStatus | null> {
    if (!isBmlPath(bmlPath) || cpqRelativePath(bmlPath) === null || this.folderOf(bmlPath).unselected) return null;
    const record = this.records.get(normalizePath(bmlPath));
    if (record === undefined && !this.folderOf(bmlPath).known) return null;
    const status = await this.statusOf(bmlPath, record);
    if (status === null) return null;
    const environment = this.service.detect(bmlPath)?.environment;
    const title = environment !== undefined && environment.name === record?.envName ? environmentTitle(environment) : undefined;
    return { ...presentStatus(status, record, title), undeployed: isUndeployed(status) };
  }

  async trackedDirtyFiles(): Promise<{ bmlPath: string; status: FileValidationStatus }[]> {
    const dirty: { bmlPath: string; status: FileValidationStatus }[] = [];
    for (const bmlPath of this.records.keys()) {
      const status = await this.statusForPath(bmlPath);
      if (status === "dirty" || status === "failed") dirty.push({ bmlPath, status });
    }
    return dirty;
  }

  /** How many of these scripts are not deployed, those of processes that are not selected included. */
  async countUndeployed(bmlPaths: readonly string[]): Promise<number> {
    const statuses = await Promise.all(bmlPaths.map((path) => this.statusOf(path, this.records.get(normalizePath(path)))));
    return statuses.filter((status) => status !== null && isUndeployed(status)).length;
  }

  async provideFileDecoration(uri: vscode.Uri): Promise<vscode.FileDecoration | undefined> {
    if (uri.scheme !== "file") return undefined;
    const shown = await this.shownStatus(uri.fsPath);
    return shown === null ? undefined : new vscode.FileDecoration(shown.mark, shown.tooltip, statusThemeColor(shown.color));
  }

  async provideCodeLenses(document: vscode.TextDocument): Promise<vscode.CodeLens[]> {
    if (document.uri.scheme !== "file" || !isBmlPath(document.uri.fsPath)) return [];
    const range = new vscode.Range(0, 0, 0, 0);
    if (cpqRelativePath(document.uri.fsPath) === null) {
      return [
        new vscode.CodeLens(range, {
          title: "$(folder-library) Move to CPQ Library (start baselining)",
          command: "argano.bml.moveToLibrary",
          arguments: [document.uri],
        }),
      ];
    }
    const shown = await this.shownStatus(document.uri.fsPath);
    return [
      new vscode.CodeLens(range, {
        title: shown === null ? "Validate on CPQ Server" : `CPQ: ${shown.words} ${shown.mark} (Click to Validate)`,
        tooltip: shown?.tooltip,
        command: "argano.bml.validateOnServer",
        arguments: [document.uri],
      }),
    ];
  }

  dispose(): void {
    this.decorationEmitter.dispose();
    this.recordEmitter.dispose();
    this.codeLensEmitter.dispose();
  }

  private folderOf(bmlPath: string): { known: boolean; unselected: boolean } {
    const key = `${environmentRootOf(bmlPath) ?? ""}|${processOfPath(bmlPath) ?? ""}`;
    const cached = this.folders.get(key);
    if (cached !== undefined && cached.until > Date.now()) return cached;
    const folder = { until: Date.now() + FOLDER_CACHE_MS, known: this.service.detect(bmlPath) !== null, unselected: this.service.isUnselected(bmlPath) };
    this.folders.set(key, folder);
    return folder;
  }

  private setRecord(key: string, record: ScriptRecord): void {
    this.records.set(key, record);
    // A record of 0.1.95 or earlier that was only validated has an empty hash: that is no proof of a download.
    const root = record.server?.from === "download" && record.server.hash !== "" && record.server.alone !== true ? environmentRootOf(key) : null;
    if (root !== null) this.downloadedRoots.add(root);
  }

  private async store(): Promise<void> {
    await this.state.update(DOWNLOADED_KEY, [...this.downloadedRoots]);
    await this.state.update(STORAGE_KEY, Object.fromEntries(this.records));
  }

  /** Null when the script does not exist. */
  private async statusOf(bmlPath: string, record: ScriptRecord | undefined): Promise<ScriptStatus | null> {
    const hashes = await this.currentHashes(bmlPath);
    if (hashes === null) return null;
    return scriptStatus(record, hashes, this.isDownloaded(bmlPath));
  }

  private isDownloaded(bmlPath: string): boolean {
    const root = environmentRootOf(bmlPath);
    return root !== null && this.downloadedRoots.has(root);
  }

  /** The hashes of the script as it is now, unsaved typing included. */
  private async currentHashes(bmlPath: string): Promise<string[] | null> {
    const metaPath = metaPathOf(bmlPath);
    const openBml = openDocument(bmlPath);
    const openMeta = openDocument(metaPath);
    if (openBml !== undefined || openMeta !== undefined) {
      const bmlText = openBml?.getText() ?? (await diskText(bmlPath));
      return bmlText === null ? null : scriptHashes(bmlText, openMeta?.getText() ?? (await diskText(metaPath)));
    }
    const key = normalizePath(bmlPath);
    const stamp = (await Promise.all([diskStamp(bmlPath), diskStamp(metaPath)])).join("|");
    const cached = this.diskHashes.get(key);
    if (cached?.stamp === stamp) return cached.hashes;
    const [bmlText, metaText] = await Promise.all([diskText(bmlPath), diskText(metaPath)]);
    if (bmlText === null) return null;
    const hashes = scriptHashes(bmlText, metaText);
    this.diskHashes.set(key, { stamp, hashes });
    return hashes;
  }
}
