import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { COMMAND_ACTIONS, PAGE_ACTIONS, permissionOf, TOOL_ACTIONS, type ActionId } from "../../src/shared/permissions.ts";
import { PERMISSIONS } from "../../src/shared/service-contract.ts";

const root = join(import.meta.dirname, "../..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { contributes: { commands: { command: string }[]; languageModelTools: { name: string }[] } };
const filesIn = (folder: string): { name: string; text: string }[] =>
  readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => ({ name, text: readFileSync(join(root, folder, name), "utf8") }));
const client = filesIn("src/client");

test("every command and AI tool of package.json has its permission, or says that it needs none", () => {
  assert.deepEqual(manifest.contributes.commands.map(({ command }) => command.replace("argano.bml.", "")).filter((name) => !Object.hasOwn(COMMAND_ACTIONS, name)), []);
  assert.deepEqual(manifest.contributes.languageModelTools.map(({ name }) => name).sort(), Object.keys(TOOL_ACTIONS).sort());
});

test("commands and questions go through the modules that record them", () => {
  const direct = /vscode\.commands\.register(TextEditor)?Command\(|vscode\.window\.show(ErrorMessage|WarningMessage|QuickPick|InputBox|SaveDialog|OpenDialog)\b/;
  const own = new Set(["register-command.ts", "dialogs.ts"]);
  assert.deepEqual(client.filter(({ name, text }) => !own.has(name) && direct.test(text)).map(({ name }) => name), []);
});

test("every command in the list exists, and every page action is a message of a page that is recorded", () => {
  const source = [...client, ...filesIn("src/shared").filter(({ name }) => name !== "permissions.ts")].map(({ text }) => text.replaceAll("\r\n", "\n")).join("\n");
  assert.deepEqual(Object.keys(COMMAND_ACTIONS).filter((name) => !source.includes(`"argano.bml.${name}"`)), []);
  for (const action of Object.keys(PAGE_ACTIONS)) {
    const [page, message] = action.split(".");
    if (message === undefined) assert.ok(source.includes(`runAction("${page}"`), action);
    else {
      assert.ok(source.includes(`onPage("${page}"`), action);
      assert.match(source, new RegExp(`type === "${message}"|case "${message}"|^ +${message}(:|,$)`, "m"), action);
    }
  }
});

test("what changes CPQ needs a permission", () => {
  const needed: Partial<Record<ActionId, string>> = {
    saveToServer: "save",
    deployToServer: "deploy",
    deployProcess: "commerceOperations",
    repopulateColumnData: "commerceOperations",
    "tasks.cancel": "cancelDeleteTasks",
    "tasks.deleteTasks": "cancelDeleteTasks",
    editUser: "manageCpqUsers",
    "editUser.save": "manageCpqUsers",
    createSimilarUser: "manageCpqUsers",
    "createUser.create": "manageCpqUsers",
    resetUserPassword: "manageCpqUsers",
    "resetPassword.reset": "manageCpqUsers",
    inactivateUser: "manageCpqUsers",
    activateUser: "manageCpqUsers",
    "users.addGroup": "manageCpqUsers",
    "users.removeGroup": "manageCpqUsers",
    "users.addUser": "manageCpqUsers",
    "users.removeUser": "manageCpqUsers",
  };
  for (const [action, permission] of Object.entries(needed)) assert.equal(permissionOf(action as ActionId), permission);
  // Production is asked beside save and deploy.
  const used = new Set<string | null>(Object.values({ ...COMMAND_ACTIONS, ...PAGE_ACTIONS, ...TOOL_ACTIONS }).map(({ permission }) => permission));
  assert.deepEqual(PERMISSIONS.filter((id) => !used.has(id)), ["changeProduction"]);
});
