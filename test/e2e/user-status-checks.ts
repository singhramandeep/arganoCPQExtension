// Checks of Inactivate User, Activate User and Reset Password against the fake CPQ (acceptance R, Y and AA of the users and
// groups). The users are fetched already. The people are made up (`FakeUsersSite`).

import assert from "node:assert/strict";
import * as vscode from "vscode";
import type { FakeUsersSite } from "../helpers/fake-users-site.ts";
import { answerQuestions, closeTabs, isInNoFile } from "./user-page-helpers.ts";
import type { UsersCheckDeps } from "./users-checks.ts";
import { clickInPage, inWebview, isInPage, webviewPages } from "./webview-text.ts";

type StatusDeps = Pick<UsersCheckDeps, "site" | "people" | "said" | "setEnvironment" | "check" | "until">;

const SITE = { tag: "DEV", restVersion: 18 };
const USER = JSON.stringify(["_host", "jjones"]);
const ROW = { customerName: "acme", environmentName: "site", userKey: USER };
const COMMANDS = ["resetUserPassword", "inactivateUser", "activateUser"];
const TYPED = "Typed-Otter-Secret-7";
const RESET = '#save [data-act="reset"]';

const groupsOf = (people: FakeUsersSite): string[] => people.groups.filter(({ members }) => members.includes("jjones")).map(({ variableName }) => variableName);
const showUser = (): Thenable<unknown> => vscode.commands.executeCommand("argano.bml.showUsersAndGroups", { customerName: "acme", environmentName: "site", target: { user: USER } });

/** What a user does on the pages. */
function pagesOf({ until }: Pick<StatusDeps, "until">) {
  const shows = (what: string, selector: string, words: string): Promise<true> =>
    until(what, () => isInPage(selector, `doc.querySelector(${JSON.stringify(selector)}).textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(words)})`));
  const click = async (selector: string): Promise<void> => {
    await until(`${selector} to be on`, () => isInPage(selector, `!doc.querySelector(${JSON.stringify(selector)}).disabled`));
    await clickInPage(selector);
  };
  const put = (id: string, value: string): Promise<true> =>
    until(`the field ${id}`, () => inWebview(`#${id}`, `const input = doc.getElementById(${JSON.stringify(id)}); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event("input", { bubbles: true }))`));
  return { shows, click, put };
}

async function statusChecks({ people, check, until }: StatusDeps): Promise<void> {
  const { shows, click } = pagesOf({ until });

  await check("Inactivate User and then Activate User in the list leave the groups as they were, with one call each", async () => {
    const before = groupsOf(people);
    assert.ok(before.length > 0);
    people.sent.length = 0;
    const { asked, restore } = answerQuestions(() => undefined);
    try {
      await showUser();
      await click('#users-details [data-act="inactivateUser"]');
      await shows("the answer", "#notice", "Jones, John is inactive now.");
      await shows("the other action in the details", "#users-details", "Activate User...");
      await click('#users-details [data-act="back"]');
      await click('#users-activity [data-name="inactive"]');
      await shows("the filter that was set", "#users-filters", "Filters set: ");
      await click('#users-table [data-act="activateUser"][data-key*="jjones"]');
      await shows("the answer", "#notice", "Jones, John is active now.");
      await until("the user to leave the list of inactive users", () => isInPage("#users-table", `!doc.querySelector('#users-table [data-key*="jjones"]')`));
      await click('#users-activity [data-name="inactive"]');
      await shows("no filter after the second click", "#users-filters", "No filter is set.");
      const path = "/companies/_host/users/jjones";
      assert.deepEqual(people.writes.map((sent) => [sent.method, sent.path, sent.body]), [["PATCH", path, { status: { value: 0 } }], ["PATCH", path, { status: { value: 1 } }]]);
      assert.deepEqual(groupsOf(people), before);
      assert.match(asked[0], /^Inactivate the CPQ user Jones, John \(jjones\) on acme \/ site \(DEV\)\?/);
      assert.match(asked[1], /^Activate the CPQ user Jones, John \(jjones\)/);
      assert.equal(asked.length, 2);
    } finally {
      restore();
      await closeTabs(/^Users and Groups/);
    }
  });
}

async function passwordChecks({ site, people, said, check, until }: StatusDeps): Promise<void> {
  const { shows, click, put } = pagesOf({ until });
  const open = async (): Promise<void> => {
    await showUser();
    await click('#users-details [data-act="resetUserPassword"]');
    await until("the fields", () => isInPage("#password-first", "true"));
  };

  await check("Reset Password sends one call and leaves its password in no log, file, storage or page after it was closed", async () => {
    people.sent.length = 0;
    const { asked, restore } = answerQuestions(() => undefined);
    try {
      await open();
      for (const id of ["password-first", "password-second"]) await put(id, TYPED);
      people.override = ({ method, body }) => (method === "PATCH" ? { status: 400, body: { detail: `The password ${body.password} is not allowed` } } : undefined);
      await click(RESET);
      await shows("the reason without the password", "#notice", "CPQ says: The password (password) is not allowed.");
      people.override = () => undefined;
      await clickInPage("#password-generate");
      await until("a generated password", () => isInPage("#password-first", `/^([A-Z][a-z]+-){4}\\d\\d$/.test(doc.getElementById("password-first").value)`));
      await click(RESET);
      await shows("that the password stays", "#save", "The password is changed. It stays on this page until you close it.");
      const generated = String(people.writes.at(-1)?.body.password);
      assert.match(generated, /^([A-Z][a-z]+-){4}\d\d$/);
      assert.deepEqual(people.writes.map(({ body }) => body), [TYPED, generated].map((password) => ({ password, emailPassword: true })));
      assert.ok(!asked.join("\n").includes(generated) && !asked.join("\n").includes(TYPED), "not in a question");
      for (const html of await webviewPages()) assert.ok(!html.includes(generated) && !html.includes(TYPED), "not in what is drawn");
      await closeTabs(/^Reset Password/);
      await until("the page to be gone", async () => ((await webviewPages()).some((html) => html.includes('id="password-first"')) ? undefined : true));
      await isInNoFile([generated, TYPED], site, said.messages);
      await open();
      await until("empty fields on a new page", () => isInPage("#password-first", `doc.getElementById("password-first").value === "" && doc.getElementById("password-second").value === ""`));
    } finally {
      people.override = () => undefined;
      restore();
      await closeTabs(/^(Reset Password|Users and Groups)/);
    }
  });
}

async function refusalChecks({ people, said, setEnvironment, check, until }: StatusDeps): Promise<void> {
  const { shows } = pagesOf({ until });

  await check("Reset Password, Inactivate User and Activate User are refused with the reason on a read-only environment", async () => {
    people.sent.length = 0;
    try {
      await setEnvironment({ ...SITE, mode: "read-only" });
      for (const command of COMMANDS) {
        const before = said.messages.length;
        await vscode.commands.executeCommand(`argano.bml.${command}`, ROW);
        assert.match(said.messages.slice(before).join("\n"), /read-only/i, command);
      }
      await showUser();
      await shows("the reason on the page", "#users-details", "read-only in this extension");
      await until("the buttons that are off", () => isInPage("#users-details", `["resetUserPassword", "inactivateUser"].every((act) => doc.querySelector('#users-details [data-act="' + act + '"]').disabled)`));
      assert.deepEqual(people.sent, []);
    } finally {
      await setEnvironment(SITE);
      await closeTabs(/^Users and Groups/);
    }
  });
}

/** The user is active again after these checks, and the stored users are still there. */
export async function userStatusChecks(deps: StatusDeps): Promise<void> {
  await statusChecks(deps);
  await passwordChecks(deps);
  await refusalChecks(deps);
}
