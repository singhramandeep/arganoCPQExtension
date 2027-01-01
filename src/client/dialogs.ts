// Messages and questions of VS Code. They work the same; an action in which the user saw an error, or closed a question,
// is recorded that way. Use these, never `vscode.window.show...` (a test checks).

import * as vscode from "vscode";
import { noteCancelled, noteFailed } from "./action-scope.ts";

type Window = typeof vscode.window;

const isModal = (options: unknown): boolean => typeof options === "object" && options !== null && (options as vscode.MessageOptions).modal === true;

/** `undefined` is how VS Code says that the user closed the question. */
function asked<T extends Thenable<unknown>>(answer: T): T {
  return answer.then((value: unknown) => {
    if (value === undefined) noteCancelled();
    return value;
  }) as T;
}

export const showErrorMessage = ((...args: Parameters<Window["showErrorMessage"]>) => {
  noteFailed();
  return vscode.window.showErrorMessage(...args);
}) as Window["showErrorMessage"];

export const showWarningMessage = ((...args: Parameters<Window["showWarningMessage"]>) => {
  const answer = vscode.window.showWarningMessage(...args);
  // Any other warning only tells something, and the work does not wait for it.
  return isModal(args[1]) ? asked(answer) : answer;
}) as Window["showWarningMessage"];

export const showQuickPick = ((...args: Parameters<Window["showQuickPick"]>) => asked(vscode.window.showQuickPick(...args))) as Window["showQuickPick"];
export const showInputBox: Window["showInputBox"] = (...args) => asked(vscode.window.showInputBox(...args));
export const showSaveDialog: Window["showSaveDialog"] = (...args) => asked(vscode.window.showSaveDialog(...args));
export const showOpenDialog: Window["showOpenDialog"] = (...args) => asked(vscode.window.showOpenDialog(...args));
