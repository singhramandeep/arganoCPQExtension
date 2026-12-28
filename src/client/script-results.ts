// The last result of Validate, Save, Deploy and Pre-Publish Check of each script, for the CPQ tab. In memory only, because errors can quote customer code.

import * as vscode from "vscode";
import { normalizePath } from "../shared/pathing.ts";

export type CheckKind = "server" | "prePublish";

export interface CheckResult {
  /** For example "Validate". */
  title: string;
  at: string;
  /** For example "Acme / DEV"; empty for a check on this computer. */
  place: string;
  passed: boolean;
  issues: readonly { line: number | null; message: string; severity: "error" | "warning" }[];
  /** The text that was checked, to know whether the script changed since. */
  code: string;
}

class ScriptResults {
  private readonly results = new Map<string, Map<CheckKind, CheckResult>>();
  private readonly changed = new vscode.EventEmitter<string>();
  readonly onDidChange = this.changed.event;

  set(path: string, kind: CheckKind, result: Omit<CheckResult, "at">): void {
    const key = normalizePath(path);
    this.results.set(key, new Map([...(this.results.get(key) ?? []), [kind, { ...result, at: new Date().toISOString() }]]));
    this.changed.fire(path);
  }

  /** Newest first. */
  of(path: string): readonly CheckResult[] {
    return [...(this.results.get(normalizePath(path))?.values() ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  }
}

export const scriptResults = new ScriptResults();
