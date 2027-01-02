// The password of a CPQ user on a page: typed twice or generated, judged, and copied. The fields are in password-part-html.ts.
// Only the page holds the password. Nothing here keeps it, and it must never be in a log, a message, a title or what is drawn.

import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import type { ChosenPassword } from "../shared/cpq-user-writes.ts";
import { generatePassword, passwordProblem, passwordWarnings } from "../shared/memorable-password.ts";
import type { PasswordUser } from "../shared/memorable-password.ts";
import { showErrorMessage } from "./dialogs.ts";
import { log } from "./files.ts";
import { passwordJudgedHtml } from "./webviews/password-part-html.ts";

export interface PasswordPartDeps {
  /** The folder `resources` of the extension. */
  resources: string;
  output: vscode.OutputChannel;
  /** Sends a message to the page. */
  post: (message: object) => Thenable<unknown>;
  /** Whose password it is, as the page has it now. */
  user: () => PasswordUser;
}

type Message = Readonly<Record<string, unknown>>;
const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** The password in the message that sends it; null when it is not there twice. Use it at once and keep it nowhere. */
export function chosenPassword({ password }: Message): ChosenPassword | null {
  const { first, second, isEmailed } = (typeof password === "object" && password !== null ? password : {}) as Message;
  const value = textOf(first);
  return passwordProblem(value, textOf(second)) === null ? { value, isEmailed: isEmailed === true } : null;
}

export class PasswordPart {
  /** Why the password cannot be sent, or null. */
  problem: string | null = passwordProblem("", "");
  warnings: readonly string[] = [];
  private readonly deps: PasswordPartDeps;

  constructor(deps: PasswordPartDeps) {
    this.deps = deps;
  }

  /** For a page that was drawn from the start: its fields are empty again. */
  reset(): void {
    this.judge("", "");
  }

  /** What belongs in the `parts` of a draw. */
  parts(): Record<string, string> {
    return { "password-judged": passwordJudgedHtml(this.warnings) };
  }

  /** True for a message of the password fields; draw the page after it. Do not pass it on while the password is locked, except `copyPassword`. */
  async receive({ type, first, second, value }: Message): Promise<boolean> {
    if (type === "judgePassword") this.judge(textOf(first), textOf(second));
    else if (type === "generatePassword") await this.generate();
    else if (type === "copyPassword") await this.copy(textOf(value));
    else return false;
    return true;
  }

  private judge(first: string, second: string): void {
    this.problem = passwordProblem(first, second);
    this.warnings = passwordWarnings(first, this.deps.user());
  }

  /** The page fills its fields and asks for the judgement, as for a typed one. */
  private async generate(): Promise<void> {
    const words = this.words();
    if (words !== null) await this.deps.post({ type: "password", value: generatePassword(words, randomInt) });
  }

  private words(): string[] | null {
    try {
      return JSON.parse(readFileSync(join(this.deps.resources, "password-words.json"), "utf8")) as string[];
    } catch (error) {
      log(this.deps.output, "The words for passwords could not be read", error);
      void showErrorMessage("A password could not be generated. Type a password instead.");
      return null;
    }
  }

  private async copy(value: string): Promise<void> {
    try {
      await vscode.env.clipboard.writeText(value);
      await this.deps.post({ type: "passwordCopied" });
    } catch {
      // Without the error, which could quote what was copied.
      log(this.deps.output, "A password could not be copied to the clipboard");
      void showErrorMessage("The password could not be copied. Select Show and copy it by hand.");
    }
  }
}
