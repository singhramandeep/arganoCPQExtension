// After the users and groups were fetched and looked at, nothing about them is in a log, in the activity that is sent, or in an
// answer of an AI tool (acceptance M of the users and groups). The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import type { SyncRequest } from "../../src/shared/service-contract.ts";
import type { answerDialogs } from "./cpq-server.ts";
import { closeTabs } from "./user-page-helpers.ts";
import { clickInPage, isInPage } from "./webview-text.ts";

/** Names, logins, emails, company logins and group names of the made-up site. */
const PRIVATE = ["jjones", "jones", "msmith", "pbrown", "paula", "acme.example.com", "acmehost", "globex", "salesEast", "Sales East", "testGroup", "Test Group One", "secretFolder"];
const leaksIn = (text: string): string[] => PRIVATE.filter((value) => text.toLowerCase().includes(value.toLowerCase()));

export interface PrivacyCheckDeps {
  customer: string;
  environment: string;
  /** The folder of the environment. */
  site: string;
  /** What the access service got, also later. */
  synced: readonly SyncRequest[];
  said: ReturnType<typeof answerDialogs>["said"];
  check: (name: string, run: () => Promise<void>) => Promise<void>;
  until: <T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs?: number) => Promise<T>;
}

/** Every log of VS Code in this run, with the output of the extension. */
function logs(): string {
  const folder = join(process.env.BML_E2E_PROFILE ?? "", "logs");
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8")).join("\n");
}

/** The answer of each AI tool, asked as Claude Code does. */
async function aiAnswers(script: string): Promise<Record<string, string>> {
  const bridges = join(homedir(), ".argano-bml", "bridges");
  const own = readdirSync(bridges).map((name) => JSON.parse(readFileSync(join(bridges, name), "utf8")) as { pid: number; port: number; token: string }).find(({ pid }) => pid === process.pid);
  assert.ok(own);
  const { packageJSON } = vscode.extensions.getExtension("argano.argano-oracle-cpq-bml") ?? assert.fail("the extension is missing");
  const answers: Record<string, string> = {};
  for (const { name } of packageJSON.contributes.languageModelTools as { name: string }[]) {
    const response = await fetch(`http://127.0.0.1:${own.port}/call`, { method: "POST", headers: { authorization: `Bearer ${own.token}` }, body: JSON.stringify({ name, input: { query: "user group", filePath: script } }) });
    answers[name] = await response.text();
  }
  return answers;
}

export async function usersPrivacyCheck({ customer, environment, site, synced, said, check, until }: PrivacyCheckDeps): Promise<void> {
  const row = { customerName: customer, environmentName: environment };
  const { showQuickPick } = vscode.window;

  await check("after Get Users and Groups no name, login, email or group is in a log, the activity or an answer of an AI tool", async () => {
    Object.assign(vscode.window, { showQuickPick: async (items: unknown[]) => items });
    try {
      said.answers.splice(0, said.answers.length, "Continue");
      assert.equal(await vscode.commands.executeCommand("argano.bml.getUsersAndGroups", row), true, said.messages.at(-1));
      assert.ok(leaksIn(readFileSync(join(site, "users-and-groups/users-and-groups.json"), "utf8")).length > 8, "the names are on this computer");
      await vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { ...row, target: { tab: "users", filters: {} } });
      await until("the list", () => isInPage('#users-table [data-key*="jjones"]', "true"));
      await clickInPage('#users-table [data-act="openUser"][data-key*="jjones"]');
      await until("the user", () => isInPage("#users-details", 'doc.querySelector("#users-details").textContent.includes("Jones, John")'));
      await clickInPage('#users-details [data-act="openGroup"][data-key*="salesEast"]');
      await until("the group", () => isInPage("#groups-details", 'doc.querySelector("#groups-details").textContent.includes("Sales East")'));

      const events = (): string => JSON.stringify(synced.flatMap((request) => request.events));
      await until("the activity", () => (events().includes('"getUsersAndGroups"') ? true : undefined), 70_000);
      assert.deepEqual(leaksIn(JSON.stringify(synced)), [], "the activity");

      const script = join(site, "developerTools/bmlLibrary/other/other.bml");
      assert.ok(existsSync(script));
      const answers = await aiAnswers(script);
      assert.ok(Object.keys(answers).length >= 10);
      for (const [name, answer] of Object.entries(answers)) assert.deepEqual(leaksIn(answer), [], name);

      const written = logs();
      assert.match(written, /\/companies\/…\/users/, "the requests are in the log");
      assert.deepEqual(leaksIn(written), [], "the logs");
    } finally {
      Object.assign(vscode.window, { showQuickPick });
      await closeTabs(/^Users and Groups/);
    }
  });
}
