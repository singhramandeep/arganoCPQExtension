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
import { clickInPage, inWebview, isInPage } from "./webview-text.ts";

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

/** The Users and Groups page, which the fetch before opened with its changes. */
async function usersPageChecks({ people, check, until, fetchUsers }: Pick<UsersCheckDeps, "people" | "check" | "until"> & { fetchUsers: () => Thenable<unknown> }): Promise<void> {
  const text = (selector: string): string => `doc.querySelector(${JSON.stringify(selector)}).textContent.replace(/\\s+/g, " ")`;
  const shows = (what: string, selector: string, words: string): Promise<true> => until(what, () => isInPage(selector, `${text(selector)}.includes(${JSON.stringify(words)})`));
  const choose = (filter: string, value: string): Promise<true> =>
    until(`the filter ${filter}`, () => inWebview("#users-" + filter, `const list = doc.getElementById("users-${filter}"); list.value = ${JSON.stringify(value)}; if (list.value !== ${JSON.stringify(value)}) return ""; list.dispatchEvent(new Event("change", { bubbles: true }))`));

  await check("Users and Groups opens with exactly the changes of a fetch, with old and new values", async () => {
    await shows("the Changes tab after the fetch with a change", "#changes-list", "1 group change");
    const restore = answerLists((_title, items) => items);
    try {
      Object.assign(people.user("jjones") ?? {}, { jobTitle: "Engineer" });
      Object.assign(people.user("pbrown") ?? {}, { status: { value: 0, displayValue: "Inactive" } });
      assert.equal(await fetchUsers(), true);
    } finally {
      restore();
    }
    await shows("the totals of the newest fetch", "#changes-list", "1 disabled, 1 changed");
    await until("two rows with their values", () => isInPage("#changes-list tbody", `JSON.stringify([...doc.querySelectorAll("#changes-list tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()).filter((words) => words !== ""))) === ${JSON.stringify(JSON.stringify([["Disabled", "Brown, Paula pbrown", "Active", "Inactive"], ["Job title", "Jones, John jjones", "Sales clerk", "Engineer"]]))}`));
  });

  await check("Users and Groups filters by type, email domain and time zone together, and a number sets its filter", async () => {
    await clickInPage('[data-tab="users"]');
    await shows("all users", "#users-table", "4 of 4");
    await choose("type", "FullAccess");
    await choose("domain", "acme.example.com");
    await choose("timeZone", "Chicago");
    await inWebview("#users-text", 'const field = doc.getElementById("users-text"); field.value = "jones"; field.dispatchEvent(new Event("input", { bubbles: true }))');
    await shows("one user for all filters together", "#users-table", "1 of 4");
    await until("the filters and the text to stay", () => isInPage("#users-type", 'doc.getElementById("users-type").value === "FullAccess" && doc.getElementById("users-timeZone").value === "Chicago" && doc.getElementById("users-text").value === "jones"'));
    await clickInPage(`#users-summary [data-filters='{"status":"no"}']`);
    await shows("the inactive users", "#users-table", "2 of 4");
    await until("only the filter of the number", () => isInPage("#users-status", 'doc.getElementById("users-status").value === "no" && doc.getElementById("users-type").value === "" && doc.getElementById("users-text").value === ""'));
  });

  await check("Users and Groups links open the group of a user, and a user of the group", async () => {
    await clickInPage('#users-table [data-act="openUser"][data-key*="msmith"]');
    await shows("the details of the user", "#users-details", "Smith, Mary");
    await clickInPage('#users-details [data-act="openGroup"][data-key*="salesEast"]');
    await shows("the details of the group", "#groups-details", "Sales East");
    await clickInPage('#groups-members [data-act="openUser"][data-key*="jjones"]');
    await shows("the details of the other user", "#users-details", "Jones, John");
    await clickInPage('#users-details [data-act="back"]');
    await until("the list with the filter of before", () => isInPage("#users-status", 'doc.getElementById("users-status").value === "no" && !doc.getElementById("users-list").hidden'));
    await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => label.startsWith("Users and Groups")));
  });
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

  await usersPageChecks({ people, check, until, fetchUsers });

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
