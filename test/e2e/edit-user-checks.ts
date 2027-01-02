// Checks of Edit User against the fake CPQ, which counts every write (acceptance R and S of the users and groups). The users
// are fetched already. The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import * as vscode from "vscode";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";
import type { UsersCheckDeps } from "./users-checks.ts";
import { createUserChecks } from "./create-user-checks.ts";
import { clickInPage, inWebview, isInPage } from "./webview-text.ts";

type EditDeps = Pick<UsersCheckDeps, "people" | "said" | "setEnvironment" | "check" | "until">;
type Until = UsersCheckDeps["until"];

const SITE = { tag: "DEV", restVersion: 18 };
const SAVE = '#save [data-act="save"]';

/** Answers the questions about a user. `meanwhile` runs while the question is open. */
function answerQuestions(meanwhile: () => Thenable<unknown> | void): { asked: string[]; restore: () => void } {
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

const closePages = (): Thenable<unknown> => vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label }) => /^(Edit User|Users and Groups)/.test(label)));

/** What a user does on the page. */
function editPage(until: Until) {
  const shows = (what: string, selector: string, words: string): Promise<true> =>
    until(what, () => isInPage(selector, `doc.querySelector(${JSON.stringify(selector)}).textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`));
  const holds = (field: string, value: string): Promise<true> => until(`${field} to be ${value}`, () => isInPage(`#field-${field}`, `doc.getElementById("field-${field}").value === ${JSON.stringify(value)}`));
  return {
    shows,
    holds,
    /** From the details of the user on the page Users and Groups. */
    open: async (): Promise<void> => {
      const user = JSON.stringify(["_host", "jjones"]);
      await vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target: { user } });
      await until("the button Edit User", () => isInPage('#users-details [data-act="editUser"]', `!doc.querySelector('#users-details [data-act="editUser"]').disabled`));
      await clickInPage('#users-details [data-act="editUser"]');
      await until("the fields", () => isInPage("#field-jobTitle", "true"));
    },
    type: async (field: string, value: string): Promise<void> => {
      await inWebview(`#field-${field}`, `const input = doc.getElementById("field-${field}"); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event("input", { bubbles: true }))`);
      await shows(`the change of ${field}`, "#changes", value);
    },
    save: async (): Promise<void> => {
      await until("Save to be on", () => isInPage(SAVE, `!doc.querySelector(${JSON.stringify(SAVE)}).disabled`));
      await clickInPage(SAVE);
    },
  };
}

/** The user as before, and nothing counted. */
function startWith(people: FakeUsersSite): void {
  Object.assign(people.user("jjones") ?? {}, { jobTitle: "Engineer", phone: "" });
  people.sent.length = 0;
}

async function savesChecks({ people, check, until }: EditDeps): Promise<void> {
  const page = editPage(until);

  await check("Edit User sends only the changed fields, after a question with the old and the new values", async () => {
    startWith(people);
    const { asked, restore } = answerQuestions(() => undefined);
    try {
      await page.open();
      await page.type("jobTitle", "Manager");
      await page.save();
      await page.shows("the answer", "#notice", "Changed on CPQ.");
      assert.match(asked.join(), /^Change the CPQ user Jones, John \(jjones\) on acme \/ site \(DEV\)\?\n[\s\S]*Job title: Engineer → Manager/);
      assert.deepEqual(people.writes.map(({ method, path, body }) => [method, path, body]), [["PATCH", "/companies/_host/users/jjones", { jobTitle: "Manager" }]]);
      await page.shows("the stored user on the other page", "#users-details", "Manager");
    } finally {
      restore();
    }
  });

  await check("Edit User stops when a colleague changed the field meanwhile, shows both values and keeps the rest", async () => {
    startWith(people);
    Object.assign(people.user("jjones") ?? {}, { jobTitle: "Manager" });
    const { asked, restore } = answerQuestions(() => undefined);
    try {
      await page.type("jobTitle", "Architect");
      await page.type("phone", "555-0100");
      Object.assign(people.user("jjones") ?? {}, { jobTitle: "Director" });
      await page.save();
      await page.shows("both values", "#decide tbody", "Job titleManagerDirectorArchitect");
      assert.deepEqual(people.writes, []);
      await page.holds("phone", "555-0100");
      await clickInPage('#decide [data-act="useCpq"]');
      await page.holds("jobTitle", "Director");
      await page.holds("phone", "555-0100");
      await page.save();
      await page.shows("the answer", "#notice", "Changed on CPQ.");
      assert.deepEqual(people.writes.map(({ body }) => body), [{ phone: "555-0100" }]);
      assert.equal(asked.length, 2);
    } finally {
      restore();
    }
  });
}

async function refusalChecks({ people, said, setEnvironment, check, until }: EditDeps): Promise<void> {
  const page = editPage(until);
  const row = { customerName: "acme", environmentName: "site", userKey: JSON.stringify(["_host", "jjones"]) };
  const refuses = async (reason: RegExp): Promise<void> => {
    assert.equal(await vscode.commands.executeCommand("argano.bml.editUser", row), false);
    assert.match(said.messages.at(-1) ?? "", reason);
  };

  await check("Edit User is refused with the reason on a read-only environment, by the command and on the page", async () => {
    startWith(people);
    // A page that is open is shown again, with the reason on it.
    await closePages();
    try {
      await setEnvironment({ ...SITE, mode: "read-only" });
      await refuses(/read-only/i);
      await vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target: { user: row.userKey } });
      await page.shows("the reason on the page", "#users-details", "read-only in this extension");
      await until("the button that is off", () => isInPage('#users-details [data-act="editUser"]', `doc.querySelector('#users-details [data-act="editUser"]').disabled`));
      await closePages();
      assert.deepEqual(people.writes, []);
    } finally {
      await setEnvironment(SITE);
    }
  });

  // The last one: the stored users go when the environment becomes production.
  await check("Edit User sends nothing when the environment becomes read-only or production while the question is open", async () => {
    startWith(people);
    await page.open();
    const changes: [object, string][] = [[{ mode: "read-only" }, "read-only in this extension"], [{ type: "prod" }, "argano.bml.users.allowProduction"]];
    try {
      for (const [change, reason] of changes) {
        const { asked, restore } = answerQuestions(() => setEnvironment({ ...SITE, ...change }));
        try {
          await page.type("jobTitle", "Manager");
          await page.save();
          await page.shows("the reason", "#save", reason);
          await page.holds("jobTitle", "Manager");
          assert.equal(asked.length, 1);
        } finally {
          restore();
          await setEnvironment(SITE);
        }
        await until("Save to be on again", () => isInPage(SAVE, `!doc.querySelector(${JSON.stringify(SAVE)}).disabled`));
      }
      assert.deepEqual(people.writes, []);
    } finally {
      await closePages();
    }
  });
}

export async function editUserChecks(deps: EditDeps & Pick<UsersCheckDeps, "site">): Promise<void> {
  await savesChecks(deps);
  // Before the last check, which takes the stored users away.
  await createUserChecks(deps);
  await refusalChecks(deps);
}
