// Checks of the step Get Users and Groups: what Git sees, what a failed fetch leaves, and where production users are kept.
// The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";
import type { answerDialogs } from "./cpq-server.ts";

interface UsersCheckDeps {
  /** The folder of the environment. */
  site: string;
  people: FakeUsersSite;
  said: ReturnType<typeof answerDialogs>["said"];
  setEnvironment: (more: object) => Thenable<void>;
  check: (name: string, run: () => Promise<void>) => Promise<void>;
  until: <T>(description: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs?: number) => Promise<T>;
}

type Item = { label: string; picked?: boolean };

/** Ticks what `choose` gives in every list, until `restore`. */
function answerLists(choose: (title: string, items: Item[]) => Item[]): () => void {
  const { showQuickPick } = vscode.window;
  Object.assign(vscode.window, { showQuickPick: async (items: Item[], options?: { title?: string }) => choose(options?.title ?? "", items) });
  return () => void Object.assign(vscode.window, { showQuickPick });
}

/** What `git status` says about the folder, with a repository of its own, so that Git in VS Code does not notice it. */
function gitStatus(folder: string): string {
  const repository = mkdtempSync(join(tmpdir(), "bml-git-"));
  const git = (...args: string[]): string => execFileSync("git", [`--git-dir=${join(repository, ".git")}`, `--work-tree=${folder}`, ...args], { cwd: folder, encoding: "utf8" });
  try {
    git("init", "-q");
    return git("status", "--porcelain", "--untracked-files=all");
  } finally {
    rmSync(repository, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export async function usersChecks({ site, people, said, setEnvironment, check, until }: UsersCheckDeps): Promise<void> {
  const folder = join(site, "users-and-groups");
  const fetchUsers = (): Thenable<unknown> => vscode.commands.executeCommand("argano.bml.getUsersAndGroups", { customerName: "acme", environmentName: "site" });
  const stored = (): string[] => ["users-and-groups.json", "changes.json"].map((name) => readFileSync(join(folder, name), "utf8"));
  const last = (): string => said.messages.at(-1) ?? "";

  await check("Get Users and Groups stores the chosen companies, and Git sees no file of them", async () => {
    const restore = answerLists((_title, items) => items);
    try {
      said.answers.push("Continue");
      assert.equal(await fetchUsers(), true, last());
      assert.match(last(), /^Got 4 users and 2 user groups of acme \/ site \(DEV\)\./);
      assert.match(stored()[0], /pbrown/);
      const status = gitStatus(site);
      assert.match(status, /developerTools/, "Git does see the scripts");
      assert.doesNotMatch(status, /users-and-groups/);
    } finally {
      restore();
    }
  });

  await check("Get Users and Groups that fails halfway leaves the users and the changes as they were", async () => {
    const restore = answerLists((_title, items) => items);
    try {
      const before = stored();
      people.groups[0].members.push("msmith");
      people.override = ({ path }) => (path.startsWith("/companies/globex/users") ? { status: 500 } : undefined);
      assert.equal(await fetchUsers(), false);
      assert.match(last(), /^Get Users and Groups failed: The users of a partner organization \(company 2 of 2\) could not be read: .*HTTP 500.* No files were changed\.$/);
      assert.deepEqual(stored(), before);
      people.override = () => undefined;
      assert.equal(await fetchUsers(), true, last());
      assert.match(stored()[1], /salesEast/, "the next complete fetch finds the change");
    } finally {
      people.override = () => undefined;
      restore();
    }
  });

  await check("Get Users and Groups keeps production users on this computer only with the tick", async () => {
    let isKept = false;
    const restore = answerLists((title, items) => (title.startsWith("Production") && !isKept ? [] : items));
    try {
      await setEnvironment({ tag: "DEV", type: "prod", restVersion: 18 });
      await until("the files to go when the environment becomes production", () => (existsSync(folder) ? undefined : true));
      assert.equal(await fetchUsers(), true, last());
      assert.equal(existsSync(folder), false, "in memory only");
      isKept = true;
      assert.equal(await fetchUsers(), true, last());
      assert.match(stored()[0], /pbrown/);
      isKept = false;
      assert.equal(await fetchUsers(), true, last());
      assert.equal(existsSync(folder), false, "the tick was taken away");
    } finally {
      restore();
      await setEnvironment({ tag: "DEV", restVersion: 18 });
    }
  });
}
