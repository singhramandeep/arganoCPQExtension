// Checks of the step Get Users and Groups: what Git sees, what a failed fetch leaves, and where production users are kept;
// and of its page, with the access of the groups.
// The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";
import type { answerDialogs } from "./cpq-server.ts";
import { editUserChecks } from "./edit-user-checks.ts";
import { clickInMessage, clickInPage, clickRow, closeOtherLists, inWebview, isInPage, menuOfRow, scrollExplorer, selectedRow, workbenchText } from "./webview-text.ts";

export interface UsersCheckDeps {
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

/** The access of the groups on the page. */
async function groupAccessChecks({ people, said, check, until }: Pick<UsersCheckDeps, "people" | "said" | "check" | "until">): Promise<void> {
  const shows = (what: string, selector: string, words: string): Promise<true> =>
    until(what, () => isInPage(selector, `doc.querySelector(${JSON.stringify(selector)}).textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`));
  const asked = (group: string): number => people.sent.filter(({ path }) => path === `/companies/_host/groups/${group}/segments`).length;
  const openPage = (target: object): Thenable<unknown> => vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target });

  await check("Users and Groups reads the access of a group when it is opened the first time, and opens what is on or partly on", async () => {
    await openPage({ tab: "groups", filters: {} });
    await until("the list of groups", () => isInPage('#groups-table [data-key*="salesEast"]', "true"));
    await clickInPage('#groups-table [data-act="openGroup"][data-key*="salesEast"]');
    await shows("the access", "#groups-segments", "Developer Tools _developerTools Partly");
    await until("the folder that is partly on to be open", () => isInPage("#groups-segments details", 'doc.querySelector("#groups-segments details").open && doc.querySelector("#groups-segments .leaf").textContent.includes("Secret Folder secretFolder Off")'));
    await clickInPage("#groups-segments summary");
    await clickInPage('#groups-details [data-act="back"]');
    await until("the list again", () => isInPage("#groups-list", '!doc.getElementById("groups-list").hidden'));
    await clickInPage('#groups-table [data-act="openGroup"][data-key*="salesEast"]');
    await shows("the access again", "#groups-segments", "Secret Folder");
    assert.equal(asked("salesEast"), 1);
  });

  await check("Users and Groups finds a changed access segment with Refresh, and shows it under Changes", async () => {
    try {
      people.override = ({ path }) => (path.endsWith("/segments") ? { status: 200, body: { items: [{ title: "Developer Tools", variableName: "_developerTools", status: 1, segments: { items: [{ title: "Secret Folder", variableName: "secretFolder", status: 2 }] } }] } } : undefined);
      await clickInPage('#groups-segments [data-act="readAccess"]');
      await shows("the change", "#groups-segments", "1 access change since it was read before");
      await clickInPage('[data-tab="changes"]');
      await until("its row with both values", () => isInPage("#changes-list tbody", `[...doc.querySelectorAll("#changes-list tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()).join("|")).join() === "Access to Developer Tools > Secret Folder||Sales East salesEast|Off|On"`));
    } finally {
      people.override = () => undefined;
    }
  });

  await check("Load Access of All Groups keeps what was read after an error and after Cancel", async () => {
    const { fetch } = people;
    let release = (): void => undefined;
    try {
      await clickInPage('[data-tab="groups"]');
      await clickInPage('#groups-details [data-act="back"]');
      await shows("how many are loaded", "#groups-load", "Access is not loaded for 1 of 2 groups,");
      people.override = ({ path }) => (path.endsWith("/testGroup/segments") ? { status: 500 } : undefined);
      await clickInPage('[data-act="loadAllAccess"]');
      await until("the message with the failed group", () => (/^Access is loaded for 1 of 2 groups of acme \/ site \(DEV\)\. 1 could not be read\./.test(said.messages.at(-1) ?? "") ? true : undefined));
      people.override = () => undefined;
      // The group that was read before is asked for last, and CPQ does not answer until the user has cancelled.
      const before = asked("salesEast");
      const gate = new Promise<void>((resolve) => (release = resolve));
      people.fetch = async (url, init) => {
        const answer = await fetch(url, init);
        if (String(url).includes("/salesEast/segments")) await gate;
        return answer;
      };
      await clickInPage('[data-act="loadAllAccess"]');
      await until("the question for the last group", () => (asked("salesEast") > before ? true : undefined));
      await until("the Cancel button", () => clickInMessage("Cancel"));
      await until("the message after the cancel", () => (/^Loading was cancelled\. Access is loaded for 2 of 2 groups/.test(said.messages.at(-1) ?? "") ? true : undefined));
      await shows("what was read", "#groups-load", "Access is loaded for all 2 groups.");
    } finally {
      release();
      people.fetch = fetch;
      people.override = () => undefined;
    }
    await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => label.startsWith("Users and Groups")));
  });
}

const closeUsersPage = (): Thenable<unknown> => vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => label.startsWith("Users and Groups")));

/** 205 more users and groups, so that the last ones are beyond the first 200 rows of their list. Gives what takes them away. */
function addMany(people: FakeUsersSite): () => void {
  const { users, groups } = people;
  const before = { users: [...users._host], groups: [...groups], members: [...groups[0].members] };
  const numbers = Array.from({ length: 205 }, (_, i) => String(i).padStart(3, "0"));
  users._host.push(...numbers.map((n) => ({ ...people.user("jjones"), login: `zuser${n}`, firstName: "Zoe", lastName: `Zz${n}` })));
  groups.push(...numbers.map((n) => ({ label: `Zone ${n}`, variableName: `zone${n}`, members: n === "204" ? ["zuser204"] : [] })));
  groups[0].members.push("zuser204");
  return () => {
    users._host.splice(0, Infinity, ...before.users);
    groups.splice(0, Infinity, ...before.groups);
    groups[0].members = before.members;
  };
}

/** From the page to the CPQ Explorer and back (acceptance K). */
async function explorerRowChecks({ people, said, setEnvironment, check, until, fetchUsers }: Omit<UsersCheckDeps, "site"> & { fetchUsers: () => Thenable<unknown> }): Promise<void> {
  const openPage = (target: object): Thenable<unknown> => vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target });
  // The selection looks at its row once more after 250 ms; a click before that would be undone.
  const selected = (name: string): Promise<true> =>
    until(`the selected row ${name}`, async () => {
      if ((await selectedRow()) !== name) return undefined;
      await new Promise((resume) => setTimeout(resume, 600));
      return (await selectedRow()) === name ? true : undefined;
    });
  const link = (from: string, act: string, key: string): Promise<true> => until(`the link to ${key}`, () => inWebview(`${from} [data-act="${act}"][data-key*="${key}"]`, `doc.querySelector(${JSON.stringify(`${from} [data-act="${act}"][data-key*="${key}"]`)}).click()`));

  await check("Explorer rows of users and groups are selected by the links of the page, also beyond the first 200", async () => {
    const restore = answerLists((_title, items) => items);
    const takeAway = addMany(people);
    try {
      assert.equal(await fetchUsers(), true, said.messages.at(-1));
      await until("the Explorer with the full height", closeOtherLists);
      await openPage({ tab: "users", filters: { text: "jjones" } });
      await link("#users-table", "openUser", "jjones");
      await selected("Jones, John");
      assert.deepEqual(await until("the menu of a user", () => menuOfRow("Jones, John")), ["Edit User...", "Create Similar User...", "Reset Password...", "Inactivate User..."]);
      await link("#users-details", "openGroup", "salesEast");
      await selected("Sales East");
      await link("#groups-members", "openUser", "zuser204");
      await selected("Zz204, Zoe");
      await until("the row that opens the rest", async () => (/Search all\.\.\.\d+ more/.test(await workbenchText()) ? true : scrollExplorer(60)));
      await link("#users-details", "openGroup", "zone204");
      await selected("Zone 204");
    } finally {
      takeAway();
      restore();
    }
  });

  await check("Explorer rows of users and groups open their details and the rest of a list, and have Delete in their menu", async () => {
    await until("a click on Search all...", async () => (await clickRow("Search all...", "click")) ?? scrollExplorer(60));
    await until("the list of all groups", () => isInPage("#groups-table", '!doc.getElementById("groups-list").hidden && doc.getElementById("groups-text").value === "" && /207 of 207/.test(doc.getElementById("groups-table").textContent)'));
    await until("a click on a group", async () => (await clickRow("Zone 197", "click")) ?? scrollExplorer(-60));
    await until("its details", () => isInPage("#groups-details", 'doc.getElementById("groups-details").textContent.includes("Zone 197")'));
    const menu = await until("the menu of User Groups", async () => (await menuOfRow("User Groups (207)")) ?? scrollExplorer(-3000));
    assert.deepEqual(menu, ["Delete Users and Groups Data..."]);
    await closeUsersPage();
  });

  await check("Explorer rows of users and groups say after Delete that nothing is fetched, and for production since when", async () => {
    try {
      await setEnvironment({ tag: "DEV", type: "prod", restVersion: 18 });
      said.answers.push("Delete");
      assert.equal(await vscode.commands.executeCommand("argano.bml.deleteUsersAndGroups", { customerName: "acme", environmentName: "site" }), true);
      await until("both rows of production", async () => ((await workbenchText()).match(/Not fetched since VS Code started/g)?.length === 2 ? true : scrollExplorer(60)));
    } finally {
      await setEnvironment({ tag: "DEV", restVersion: 18 });
    }
    await until("both rows with the step", async () => ((await workbenchText()).match(/Not fetched\. Step 9: Get Users and Groups/g)?.length === 2 ? true : scrollExplorer(60)));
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
  await groupAccessChecks({ people, said, check, until });
  await editUserChecks({ site, people, said, setEnvironment, check, until });
  await explorerRowChecks({ people, said, setEnvironment, check, until, fetchUsers });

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
