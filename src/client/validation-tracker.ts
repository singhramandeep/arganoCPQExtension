// Tracks clean/dirty/failed CPQ validation state in workspaceState and renders Explorer/tab badges + CodeLens.

import * as vscode from "vscode";
import { normalizePath } from "../shared/pathing.ts";
import { cpqRelativePath } from "../shared/validate.ts";
import {
  computeScriptHash,
  evaluateFileStatus,
  formatCodeLensTitle,
  type FileValidationStatus,
  type ValidationRecord,
} from "../shared/validation-state.ts";
import { metaPathOf, readTextFile } from "./files.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";

const STORAGE_KEY = "argano.bml.validationRecords";

async function readLiveOrDiskText(filePath: string): Promise<string | null> {
  const openDoc = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === filePath);
  if (openDoc !== undefined) return openDoc.getText();
  return readTextFile(filePath);
}

function bmlPathFor(filePath: string): string | null {
  if (isBmlPath(filePath)) return filePath;
  if (isMetaPath(filePath)) return `${filePath.slice(0, -"-meta.json".length)}.bml`;
  return null;
}

export class ValidationTracker implements vscode.FileDecorationProvider, vscode.CodeLensProvider, vscode.Disposable {
  private readonly decorationEmitter = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
  private readonly codeLensEmitter = new vscode.EventEmitter<void>();
  private readonly records: Record<string, ValidationRecord>;
  private readonly state: vscode.Memento;

  readonly onDidChangeFileDecorations = this.decorationEmitter.event;
  readonly onDidChangeCodeLenses = this.codeLensEmitter.event;

  constructor(workspaceState: vscode.Memento) {
    this.state = workspaceState;
    this.records = { ...workspaceState.get<Record<string, ValidationRecord>>(STORAGE_KEY, {}) };
  }

  async recordDownloadedBatch(
    items: readonly { bmlPath: string; bmlText: string; metaText: string | null }[],
    envName: string,
  ): Promise<void> {
    const verifiedAt = new Date().toISOString();
    const uris: vscode.Uri[] = [];
    for (const item of items) {
      this.records[normalizePath(item.bmlPath)] = {
        hash: computeScriptHash(item.bmlText, item.metaText),
        verifiedAt,
        envName,
        source: "downloaded",
        lastResult: "passed",
      };
      uris.push(vscode.Uri.file(item.bmlPath));
    }
    await this.state.update(STORAGE_KEY, this.records);
    this.decorationEmitter.fire(uris);
    this.codeLensEmitter.fire();
  }

  async recordValidated(
    bmlPath: string,
    bmlText: string,
    metaText: string | null,
    envName: string,
    passed: boolean,
  ): Promise<void> {
    this.records[normalizePath(bmlPath)] = {
      hash: computeScriptHash(bmlText, metaText),
      verifiedAt: new Date().toISOString(),
      envName,
      source: "validated",
      lastResult: passed ? "passed" : "failed",
    };
    await this.state.update(STORAGE_KEY, this.records);
    this.decorationEmitter.fire(vscode.Uri.file(bmlPath));
    this.codeLensEmitter.fire();
  }

  notifyFileChanged(filePath: string): void {
    const targetBml = bmlPathFor(filePath);
    if (targetBml === null) return;
    this.decorationEmitter.fire(vscode.Uri.file(targetBml));
    this.codeLensEmitter.fire();
  }

  async statusForPath(bmlPath: string): Promise<FileValidationStatus> {
    const record = this.records[normalizePath(bmlPath)];
    if (record === undefined) return "unknown";
    return this.statusOf(bmlPath, record);
  }

  async trackedDirtyFiles(): Promise<{ bmlPath: string; status: FileValidationStatus }[]> {
    const dirty: { bmlPath: string; status: FileValidationStatus }[] = [];
    for (const [bmlPath, record] of Object.entries(this.records)) {
      const status = await this.statusOf(bmlPath, record);
      if (status === "dirty" || status === "failed") dirty.push({ bmlPath, status });
    }
    return dirty;
  }

  async provideFileDecoration(uri: vscode.Uri): Promise<vscode.FileDecoration | undefined> {
    if (uri.scheme !== "file" || !isBmlPath(uri.fsPath)) return undefined;
    const record = this.records[normalizePath(uri.fsPath)];
    if (record === undefined) return undefined;
    const status = await this.statusOf(uri.fsPath, record);
    return this.buildDecoration(status, record);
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
    const record = this.records[normalizePath(document.uri.fsPath)];
    const status = record !== undefined ? await this.statusOf(document.uri.fsPath, record) : "unknown";
    return [
      new vscode.CodeLens(range, {
        title: formatCodeLensTitle(status, record),
        command: "argano.bml.validateOnServer",
        arguments: [document.uri],
      }),
    ];
  }

  dispose(): void {
    this.decorationEmitter.dispose();
    this.codeLensEmitter.dispose();
  }

  private async statusOf(bmlPath: string, record: ValidationRecord): Promise<FileValidationStatus> {
    const bmlText = await readLiveOrDiskText(bmlPath);
    if (bmlText === null) return "unknown";
    const metaText = await readLiveOrDiskText(metaPathOf(bmlPath));
    return evaluateFileStatus(record, computeScriptHash(bmlText, metaText));
  }

  private buildDecoration(status: FileValidationStatus, record: ValidationRecord): vscode.FileDecoration | undefined {
    const tooltip = formatCodeLensTitle(status, record);
    if (status === "clean") {
      return new vscode.FileDecoration("✓", tooltip, new vscode.ThemeColor("testing.iconPassed"));
    }
    if (status === "dirty") {
      return new vscode.FileDecoration("●", tooltip, new vscode.ThemeColor("editorWarning.foreground"));
    }
    if (status === "failed") {
      return new vscode.FileDecoration("✗", tooltip, new vscode.ThemeColor("testing.iconFailed"));
    }
    return undefined;
  }
}
