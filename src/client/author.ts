// The user's name for the header of a Script and its Change log (setting argano.bml.authorName).

import * as vscode from "vscode";
import { addLogLine } from "../shared/library-header.ts";

export function authorName(): string {
  return vscode.workspace.getConfiguration("argano.bml").get<string>("authorName", "").trim();
}

/** Adds a Change log line for an edit made now. Code without a library header stays as it is. */
export function withLogLine(code: string, change: string): string {
  return addLogLine(code, { author: authorName(), change, now: new Date() });
}
