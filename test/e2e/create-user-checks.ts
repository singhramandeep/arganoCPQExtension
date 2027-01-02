// Checks of Create Similar User against the fake CPQ (acceptance U, V and Y of the users and groups). The users are fetched
// already. The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";
import type { UsersCheckDeps } from "./users-checks.ts";
import { clickInPage, inWebview, isInPage, webviewPages } from "./webview-text.ts";

type CreateDeps = Pick<UsersCheckDeps, "site" | "people" | "said" | "check" | "until">;

const CREATE = '#save [data-act="create"]';
const TYPED = "Typed-Moose-Secret-9";
const NORA = { login: "nora", firstName: "Nora", lastName: "Novak", email: "nora@example.com" };
const closeTabs = (title: RegExp): Thenable<unknown> => vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => title.test(label)));

/** What a user does on the page. */
function createPage({ until }: Pick<CreateDeps, "until">) {
  const shows = (what: string, selector: string, words: string): Promise<true> =>
    until(what, () => isInPage(selector, `doc.querySelector(${JSON.stringify(selector)}).textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`));
  const put = (id: string, value: string): Promise<true> =>
    until(`the field ${id}`, () => inWebview(`#${id}`, `const input = doc.getElementById(${JSON.stringify(id)}); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event("input", { bubbles: true }))`));
  return {
    shows,
    put,
    /** From the details of the user on the page Users and Groups. */
    open: async (): Promise<void> => {
      await vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target: { user: JSON.stringify(["_host", "jjones"]) } });
      await until("the button Create Similar User", () => isInPage('#users-details [data-act="createSimilarUser"]', `!doc.querySelector('#users-details [data-act="createSimilarUser"]').disabled`));
      await clickInPage('#users-details [data-act="createSimilarUser"]');
      await until("the fields", () => isInPage("#field-login", "true"));
    },
    name: async (person: object): Promise<void> => {
      for (const [field, value] of Object.entries(person)) await put(`field-${field}`, String(value));
    },
    typePassword: async (value: string): Promise<void> => {
      for (const id of ["password-first", "password-second"]) await put(id, value);
    },
    create: async (): Promise<void> => {
      await until("Create User to be on", () => isInPage(CREATE, `!doc.querySelector(${JSON.stringify(CREATE)}).disabled`));
      await clickInPage(CREATE);
    },
  };
}

/** Takes the new people away again, and what the checks changed in the one they are like. */
function cleaner(people: FakeUsersSite): () => void {
  const source = people.user("jjones") ?? {};
  const [before, members] = [{ ...source }, people.groups.map((group) => [...group.members])];
  const logins = new Set(people.users._host.map(({ login }) => login));
  return () => {
    for (const key of Object.keys(source)) if (!Object.hasOwn(before, key)) delete source[key];
    Object.assign(source, before);
    people.users._host = people.users._host.filter(({ login }) => logins.has(login));
    people.groups.forEach((group, index) => (group.members = members[index]));
    people.override = () => undefined;
    people.sent.length = 0;
  };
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

async function copyChecks(deps: CreateDeps): Promise<void> {
  const { people, said, check, until } = deps;
  const page = createPage(deps);

  await check("Create Similar User copies the values, ticks no right, and creates the user in one call", async () => {
    const clean = cleaner(people);
    try {
      Object.assign(people.user("jjones") ?? {}, { phone: "555-0100", externalSsoId: "john@sso", fax: "555-0101", isUserAdminPermEnabled: true });
      await page.open();
      await page.shows("the right of the other user", "#rights", "Jones, John has these rights: User admin.");
      await until("no right that is ticked, and what stays empty", () => isInPage("#rights", `!doc.querySelector("#rights input:checked") && doc.getElementById("field-phone").value === "" && doc.getElementById("field-externalSsoId").value === "" && doc.getElementById("field-jobTitle").value !== "" && doc.getElementById("password-emailed").checked`));
      await page.name(NORA);
      await page.typePassword(TYPED);
      people.sent.length = 0;
      said.answers.push("Create User");
      await page.create();
      await page.shows("the details of the new user", "#users-details", "Novak, Nora");
      const source = people.user("jjones") ?? {};
      const coded = Object.fromEntries(["type", "language", "currency", "timeZone", "numberFormat", "dateFormat", "units"].map((field) => [field, { value: (source[field] as { value: unknown }).value }]));
      const [{ method, path, body }, ...others] = people.writes;
      const { accessPermissions, ...rest } = body;
      assert.deepEqual([method, path, others, accessPermissions.items.length], ["POST", "/companies/_host/users", [], 2]);
      assert.deepEqual(rest, { ...NORA, ...coded, password: TYPED, emailPassword: true, status: { value: 1 }, jobTitle: source.jobTitle, enabledForSso: { value: "NOT_ENABLED" }, groups: { items: people.groups.filter(({ members }) => members.includes("jjones")).map(({ variableName }) => ({ variableName })) } });
      await page.shows("that the password stays", "#save", "The password stays on this page until you close it.");
      await until("the password that can still be copied", () => isInPage("#password-copy", `!doc.getElementById("password-copy").disabled && doc.getElementById("password-generate").disabled && doc.getElementById("password-first").value === ${JSON.stringify(TYPED)}`));
    } finally {
      clean();
      await closeTabs(/^New user/);
    }
  });

  await check("Create Similar User refuses a login that exists, also one that only CPQ has", async () => {
    const clean = cleaner(people);
    try {
      await page.open();
      await page.name({ ...NORA, login: "MSmith" });
      await page.typePassword(TYPED);
      await page.shows("the reason on the page", "#save", "A user with this login already exists.");
      people.users._host.push({ ...people.user("msmith"), login: "nadia" });
      await page.name({ login: "nadia" });
      people.sent.length = 0;
      said.answers.push("Create User");
      await page.create();
      await page.shows("the reason of CPQ", "#notice", "Nothing was sent. A user with this login already exists.");
      assert.deepEqual(people.writes, []);
    } finally {
      clean();
      await closeTabs(/^New user/);
    }
  });
}

async function passwordChecks(deps: CreateDeps): Promise<void> {
  const { site, people, said, check, until } = deps;
  const page = createPage(deps);

  await check("Create Similar User leaves its password in no log, file, storage or page after it was closed", async () => {
    const clean = cleaner(people);
    try {
      await page.open();
      await page.name({ ...NORA, login: "nina" });
      await page.typePassword(TYPED);
      people.override = ({ method, body }) => (method === "POST" ? { status: 400, body: { detail: `The password ${body.password} is not allowed` } } : undefined);
      said.answers.push("Create User");
      await page.create();
      await page.shows("the reason without the password", "#notice", "CPQ says: The password (password) is not allowed.");
      people.override = () => undefined;
      await clickInPage("#password-generate");
      await until("a generated password, shown in both fields", () => isInPage("#password-first", `/^([A-Z][a-z]+-){4}\\d\\d$/.test(doc.getElementById("password-first").value) && doc.getElementById("password-first").type === "text" && doc.getElementById("password-second").value === doc.getElementById("password-first").value`));
      said.answers.push("Create User");
      await page.create();
      await page.shows("the details of the new user", "#users-details", "nina");
      const generated = String(people.writes.at(-1)?.body.password);
      assert.match(generated, /^([A-Z][a-z]+-){4}\d\d$/);
      for (const html of await webviewPages()) assert.ok(!html.includes(generated) && !html.includes(TYPED), "not in what is drawn");

      await closeTabs(/^New user/);
      await until("the page to be gone", async () => ((await webviewPages()).some((html) => html.includes('id="password-first"')) ? undefined : true));
      // VS Code writes its storage a moment later.
      await new Promise((done) => setTimeout(done, 2000));
      const profile = process.env.BML_E2E_PROFILE ?? "";
      assert.notEqual(profile, "", "run it with scripts/e2e.mjs");
      const folders = [profile, join(site, "../..")];
      assert.ok(filesWith("Changing a user on acme / site (DEV): done", folders).found.length > 0, "the log is among the files");
      for (const password of [generated, TYPED]) {
        const { found, read } = filesWith(password, folders);
        assert.deepEqual(found, []);
        assert.ok(read > 50, `${read} files were read`);
        assert.ok(!said.messages.join("\n").includes(password));
      }
      await page.open();
      await until("empty fields on a new page", () => isInPage("#password-first", `doc.getElementById("password-first").value === "" && doc.getElementById("password-second").value === ""`));
    } finally {
      clean();
      await closeTabs(/^(New user|Users and Groups)/);
    }
  });
}

export async function createUserChecks(deps: CreateDeps): Promise<void> {
  await copyChecks(deps);
  await passwordChecks(deps);
}
