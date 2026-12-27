// Every progress notification of the extension: it counts the seconds, so the user sees that something still happens.

import * as vscode from "vscode";
import { elapsedText } from "../shared/elapsed.ts";

type Progress = vscode.Progress<{ message?: string; increment?: number }>;

/** Like `vscode.window.withProgress`, with the elapsed time behind the message. */
export function withElapsed<T>(options: vscode.ProgressOptions, task: (progress: Progress, token: vscode.CancellationToken) => Thenable<T>): Thenable<T> {
  return vscode.window.withProgress(options, async (progress, token) => {
    const startedAt = Date.now();
    let message = "";
    const textNow = (): string => {
      const elapsed = Date.now() - startedAt;
      return [message, elapsed < 1000 ? "" : elapsedText(elapsed)].filter((part) => part !== "").join(" · ");
    };
    const timer = setInterval(() => progress.report({ message: textNow() }), 1000);
    try {
      return await task(
        {
          report: (step) => {
            message = step.message ?? message;
            progress.report({ ...step, message: textNow() });
          },
        },
        token,
      );
    } finally {
      clearInterval(timer);
    }
  });
}
