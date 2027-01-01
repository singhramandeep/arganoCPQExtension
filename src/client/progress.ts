// Every progress notification of the extension: it counts the seconds, so the user sees that something still happens.

import { AsyncLocalStorage } from "node:async_hooks";
import * as vscode from "vscode";
import { clockText } from "../shared/elapsed.ts";
import { noteCancelled } from "./action-scope.ts";
import type { Clock } from "../shared/elapsed.ts";

/** Often enough that the seconds never look behind a watch; the notification is drawn only when its text changes. */
const TICK_MS = 250;

const clocks = new AsyncLocalStorage<() => Clock>();

/** Every notification that `task` shows counts from this clock, so a step with several of them does not start at 0 again. */
export const withClock = <T>(readClock: () => Clock, task: () => Promise<T>): Promise<T> => clocks.run(readClock, task);

type Progress = vscode.Progress<{ message?: string; increment?: number }>;

/** Like `vscode.window.withProgress`, with the elapsed time behind the message. */
export function withElapsed<T>(options: vscode.ProgressOptions, task: (progress: Progress, token: vscode.CancellationToken) => Thenable<T>): Thenable<T> {
  // Read here: VS Code calls the function below from elsewhere.
  const own: Clock = { startedAt: Date.now() };
  const readClock = clocks.getStore() ?? (() => own);
  // VS Code calls it from elsewhere too, and then an action would not learn what its work did.
  const inAction = AsyncLocalStorage.snapshot();
  return vscode.window.withProgress(options, (progress, token) => inAction(async () => {
    if (options.cancellable === true) token.onCancellationRequested(() => inAction(noteCancelled));
    let message = "";
    let shown = "";
    const textNow = (): string => {
      const now = Date.now();
      const clock = readClock();
      return (shown = [message, now - clock.startedAt < 1000 && clock.totalSince === undefined ? "" : clockText(clock, now)].filter((part) => part !== "").join(" · "));
    };
    const timer = setInterval(() => {
      const before = shown;
      const text = textNow();
      if (text !== before) progress.report({ message: text });
    }, TICK_MS);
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
  }));
}
