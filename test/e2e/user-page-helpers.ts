// What the checks of the pages that change a CPQ user share.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";

export const closeTabs = (title: RegExp): Thenable<unknown> => vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => title.test(label)));

/** Answers the questions about a user. `meanwhile` runs while the question is open. */
export function answerQuestions(meanwhile: () => Thenable<unknown> | void): { asked: string[]; restore: () => void } {
  const { showWarningMessage } = vscode.window;
  const asked: string[] = [];
  const answer = async (message: string, options?: { modal?: boolean; detail?: string }, ...buttons: string[]): Promise<unknown> => {
    if (options?.modal !== true) return (showWarningMessage as (...all: unknown[]) => unknown)(message, options, ...buttons);
    asked.push(`${message}\n${options.detail ?? ""}`);
    await meanwhile();
    return buttons[0];
  };
  Object.assign(vscode.window, { showWarningMessage: answer });
  return { asked, restore: () => void Object.assign(vscode.window, { showWarningMessage }) };
}

/** The files below the folders that hold `text`, also as a database writes it, and how many were read. */
function filesWith(text: string, folders: readonly string[]): { found: string[]; read: number } {
  const forms = [Buffer.from(text, "utf8"), Buffer.from(text, "utf16le")];
  const found: string[] = [];
  let read = 0;
  for (const folder of folders) {
    for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      try {
        const data = readFileSync(join(entry.parentPath, entry.name));
        read++;
        if (forms.some((form) => data.includes(form))) found.push(join(entry.parentPath, entry.name));
      } catch {
        // VS Code holds a few files of its browser, or has just removed one. The number that was read is checked.
      }
    }
  }
  return { found, read };
}

/** Checks that no password is in a file of VS Code or of the workspace, its logs included, or in a message. */
export async function isInNoFile(passwords: readonly string[], site: string, messages: readonly string[]): Promise<void> {
  // VS Code writes its storage a moment later.
  await new Promise((done) => setTimeout(done, 2000));
  const profile = process.env.BML_E2E_PROFILE ?? "";
  assert.notEqual(profile, "", "run it with scripts/e2e.mjs");
  const folders = [profile, join(site, "../..")];
  assert.ok(filesWith("Changing a user on acme / site (DEV): done", folders).found.length > 0, "the log is among the files");
  for (const password of passwords) {
    const { found, read } = filesWith(password, folders);
    assert.deepEqual(found, []);
    assert.ok(read > 50, `${read} files were read`);
    assert.ok(!messages.join("\n").includes(password));
  }
}
