// Counts the changed lines of scripts and the minutes of work. It adds up for each script and hour, and tells about an hour
// when it is over, when nothing changed for a while, and when the script or the window closes.

import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { activeEvent, linesEvent, type EventPlace, type EventScript, type EventSource } from "../shared/activity.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { countsOf, hasLines, LineTracker, noLines, type LineCounts, type LineGroup } from "../shared/line-origin.ts";
import { workspaceScriptOf } from "../shared/open-workspace.ts";
import type { ActivityEvent } from "../shared/service-contract.ts";
import { groupBeingWritten, type ScriptWriteSink } from "./script-writes.ts";

const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;
const QUIET_MS = 10 * MINUTE_MS;

export interface LineRecorderDeps {
  record: (event: ActivityEvent) => void;
  whereIs: (path: string) => { place: EventPlace | null; script: EventScript | null };
  source: EventSource;
  now: () => number;
}

interface OpenScript {
  tracker: LineTracker;
  /** When the changes that are not told yet began, and the last one. */
  since: number | null;
  lastAt: number;
}

/** All Code holds copies of CPQ that nobody edits, thousands at once. */
const isFollowed = (path: string): boolean => isBmlPath(path) && workspaceScriptOf(path)?.area !== "allCode";
const isScript = ({ uri }: vscode.TextDocument): boolean => uri.scheme === "file" && isFollowed(uri.fsPath);

export class LineRecorder implements ScriptWriteSink {
  private readonly deps: LineRecorderDeps;
  private readonly open = new Map<string, OpenScript>();
  private lastMinute: number | undefined;

  constructor(deps: LineRecorderDeps) {
    this.deps = deps;
  }

  /** The user works now. Counted once for each minute. */
  used(): void {
    const minute = Math.floor(this.deps.now() / MINUTE_MS) * MINUTE_MS;
    if (minute === this.lastMinute) return;
    this.lastMinute = minute;
    this.deps.record(activeEvent(minute, this.deps.now(), this.deps.source));
  }

  opened(document: vscode.TextDocument): void {
    if (isScript(document)) this.open.set(document.uri.fsPath, { tracker: new LineTracker(document.getText()), since: null, lastAt: 0 });
  }

  changed({ document, contentChanges, reason }: vscode.TextDocumentChangeEvent): void {
    if (contentChanges.length === 0 || !isScript(document)) return;
    const path = document.uri.fsPath;
    const script = this.open.get(path);
    if (script === undefined) return this.opened(document);
    const now = this.deps.now();
    if (script.since !== null && this.isOver(script, now)) this.tell(path, script);
    const group = groupBeingWritten(path, document.isDirty);
    script.tracker.apply(contentChanges, reason === undefined ? group : "undo");
    // Something was missed, so what is counted could be wrong: start again with the text of now.
    if (script.tracker.lineCount !== document.lineCount) return this.opened(document);
    script.since ??= now;
    script.lastAt = now;
    // A change that VS Code read from disk leaves no unsaved text.
    if (group === null && document.isDirty) this.used();
  }

  closed(document: vscode.TextDocument): void {
    const path = document.uri.fsPath;
    const script = this.open.get(path);
    if (script === undefined) return;
    this.tell(path, script);
    this.open.delete(path);
  }

  /** Each minute. */
  tick(): void {
    const now = this.deps.now();
    for (const [path, script] of this.open) if (script.since !== null && this.isOver(script, now)) this.tell(path, script);
  }

  tellAll(): void {
    for (const [path, script] of this.open) this.tell(path, script);
  }

  writing(path: string, group: LineGroup): () => void {
    if (!isFollowed(path) || this.open.has(path)) return () => undefined;
    const before = textAt(path);
    return () => {
      // It was opened for the change, which has counted it.
      if (this.open.has(path)) return;
      const after = textAt(path);
      // The first download of a script is no change of anything.
      if (after === null || (before === null && group === "downloaded")) return;
      this.record(path, this.deps.now(), countsOf(before ?? "", after, group), { created: before === null, deleted: false });
    };
  }

  created(path: string): void {
    if (isFollowed(path)) this.record(path, this.deps.now(), noLines(), { created: true, deleted: false });
  }

  deleted(path: string): void {
    if (isFollowed(path)) this.record(path, this.deps.now(), noLines(), { created: false, deleted: true });
  }

  private isOver({ since, lastAt }: OpenScript, now: number): boolean {
    return Math.floor((since ?? now) / HOUR_MS) !== Math.floor(now / HOUR_MS) || now - lastAt >= QUIET_MS;
  }

  private tell(path: string, script: OpenScript): void {
    if (script.since === null) return;
    const at = script.since;
    script.since = null;
    const counts = script.tracker.take();
    if (hasLines(counts)) this.record(path, at, counts, { created: false, deleted: false });
  }

  private record(path: string, at: number, counts: LineCounts, is: { created: boolean; deleted: boolean }): void {
    const { place, script } = this.deps.whereIs(path);
    if (script === null) return;
    const event = linesEvent({ hour: Math.floor(at / HOUR_MS) * HOUR_MS, now: this.deps.now(), counts, place, script, ...is }, this.deps.source);
    if (event !== null) this.deps.record(event);
  }
}

function textAt(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Listens to VS Code. A problem here is reported once and never reaches the editor. */
export function followScripts(recorder: LineRecorder, report: (error: unknown) => void): vscode.Disposable {
  let hasFailed = false;
  const safely = <T>(handle: (event: T) => void) => (event: T): void => {
    try {
      handle(event);
    } catch (error) {
      if (!hasFailed) report(error);
      hasFailed = true;
    }
  };
  for (const document of vscode.workspace.textDocuments) safely((d: vscode.TextDocument) => recorder.opened(d))(document);
  const pathsOf = (uris: readonly vscode.Uri[]): string[] => uris.filter(({ scheme }) => scheme === "file").map(({ fsPath }) => fsPath);
  return vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument(safely((document) => recorder.opened(document))),
    vscode.workspace.onDidChangeTextDocument(safely((event) => recorder.changed(event))),
    vscode.workspace.onDidCloseTextDocument(safely((document) => recorder.closed(document))),
    vscode.workspace.onDidCreateFiles(safely(({ files }) => pathsOf(files).forEach((path) => recorder.created(path)))),
    vscode.workspace.onDidDeleteFiles(safely(({ files }) => pathsOf(files).forEach((path) => recorder.deleted(path)))),
  );
}
