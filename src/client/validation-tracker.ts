// Stores the Script status on this computer (workspaceState) and shows it as marks and colours on files and tabs, and in the first line's lens.

import { readFile, stat } from "node:fs/promises";
import * as vscode from "vscode";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";
import { normalizePath } from "../shared/pathing.ts";
import { afterDownload, afterResult, migrateRecord, needsWork, presentStatus, scriptHashes, scriptStatus, validationStatusOf } from "../shared/script-status.ts";
import type { ActionResult, FileValidationStatus, ScriptRecord, ScriptStatus, StatusColor, StatusPresentation } from "../shared/script-status.ts";
import { cpqRelativePath, environmentRootOf } from "../shared/validate.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { metaPathOf } from "./files.ts";

const STORAGE_KEY = "argano.bml.validationRecords";

const THEME_COLORS: Readonly<Record<StatusColor, string>> = {
  orange: "charts.orange",
  red: "charts.red",
  blue: "charts.blue",
  purple: "charts.purple",
  green: "charts.green",
  grey: "disabledForeground",
};

export function statusThemeColor(color: StatusColor): vscode.ThemeColor {
  return new vscode.ThemeColor(THEME_COLORS[color]);
}

/** One script's status, ready to show. */
export interface ShownStatus extends StatusPresentation {
  needsWork: boolean;
}

/** What a server action answered for the exact text that was sent. */
export interface SentResult extends Omit<ActionResult, "hash" | "at"> {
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
  private readonly records = new Map<string, ScriptRecord>();
  /** Environment folders whose code was downloaded on this computer. */
  private readonly downloadedRoots = new Set<string>();
  /** Hashes of files on disk, so the Explorer does not read every script again on each refresh. */
  private readonly diskHashes = new Map<string, { stamp: string; hashes: string[] }>();
  private readonly state: vscode.Memento;
  private readonly service: Pick<EnvironmentService, "detect" | "isUnselected">;

  readonly onDidChangeFileDecorations = this.decorationEmitter.event;
  readonly onDidChangeCodeLenses = this.codeLensEmitter.event;

  constructor(workspaceState: vscode.Memento, service: Pick<EnvironmentService, "detect" | "isUnselected">) {
    this.state = workspaceState;
    this.service = service;
    for (const [path, value] of Object.entries(workspaceState.get<Record<string, unknown>>(STORAGE_KEY, {}))) {
      const record = migrateRecord(value);
      if (record !== undefined) this.setRecord(path, record);
    }
  }

  async recordDownloadedBatch(items: readonly { bmlPath: string; bmlText: string; metaText: string | null }[], envName: string): Promise<void> {
    const at = new Date().toISOString();
    for (const { bmlPath, bmlText, metaText } of items) this.setRecord(normalizePath(bmlPath), afterDownload(scriptHashes(bmlText, metaText)[0], at, envName));
    await this.store();
    // All files: a download also changes what a script without a record means.
    this.notifyAllChanged();
  }

  async recordResult(sent: SentResult): Promise<void> {
    const { bmlPath, bmlText, metaText, ...result } = sent;
    const key = normalizePath(bmlPath);
    this.setRecord(key, afterResult(this.records.get(key), { ...result, hash: scriptHashes(bmlText, metaText)[0], at: new Date().toISOString() }));
    await this.store();
    this.notifyFileChanged(bmlPath);
  }

  notifyAllChanged(): void {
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

  /** The status to show for a script, or null for a file that has none: outside an environment, or of a process that is not selected. */
  async shownStatus(bmlPath: string): Promise<ShownStatus | null> {
    if (!isBmlPath(bmlPath) || cpqRelativePath(bmlPath) === null || this.service.isUnselected(bmlPath)) return null;
    const record = this.records.get(normalizePath(bmlPath));
    if (record === undefined && this.service.detect(bmlPath) === null) return null;
    const status = await this.statusOf(bmlPath, record);
    return status === null ? null : { ...presentStatus(status, record), needsWork: needsWork(status) };
  }

  async trackedDirtyFiles(): Promise<{ bmlPath: string; status: FileValidationStatus }[]> {
    const dirty: { bmlPath: string; status: FileValidationStatus }[] = [];
    for (const bmlPath of this.records.keys()) {
      const status = await this.statusForPath(bmlPath);
      if (status === "dirty" || status === "failed") dirty.push({ bmlPath, status });
    }
    return dirty;
  }

  /** How many scripts that CPQ also has were changed in this environment folder and not saved to CPQ: a download overwrites them. */
  async countUnsavedChanges(environmentRoot: string): Promise<number> {
    const root = `${normalizePath(environmentRoot)}/`;
    let count = 0;
    for (const [bmlPath, record] of this.records) {
      if (!bmlPath.startsWith(root)) continue;
      const status = await this.statusOf(bmlPath, record);
      if (status !== null && !status.isNew && needsWork(status) && status.stage !== "saved") count++;
    }
    return count;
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
    this.codeLensEmitter.dispose();
  }

  private setRecord(key: string, record: ScriptRecord): void {
    this.records.set(key, record);
    // A record of 0.1.95 or earlier that was only validated has an empty hash: that is no proof of a download.
    const root = record.server?.from === "download" && record.server.hash !== "" ? environmentRootOf(key) : null;
    if (root !== null) this.downloadedRoots.add(root);
  }

  private async store(): Promise<void> {
    await this.state.update(STORAGE_KEY, Object.fromEntries(this.records));
  }

  /** Null when the script does not exist. */
  private async statusOf(bmlPath: string, record: ScriptRecord | undefined): Promise<ScriptStatus | null> {
    const hashes = await this.currentHashes(bmlPath);
    if (hashes === null) return null;
    const root = environmentRootOf(bmlPath);
    return scriptStatus(record, hashes, root !== null && this.downloadedRoots.has(root));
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
