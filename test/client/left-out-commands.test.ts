// The real Leave Out of Checks and Include in Checks commands, with a stand-in for the VS Code API.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env, output, reset, root, seen, write } from "../helpers/vscode-stub.ts";

const { includeInChecksCommand, leaveOutOfChecksCommand } = await import("../../src/client/commands/left-out.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");

type Say = (text: string, ...buttons: string[]) => Promise<string | undefined>;
interface Stub {
  window: { activeTextEditor?: unknown; showInformationMessage: Say; showErrorMessage: Say };
  workspace: { getWorkspaceFolder: () => unknown };
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
const say = stub.window.showInformationMessage;
const workspaceFolder = stub.workspace.getWorkspaceFolder;
const service = new EnvironmentService({} as never, output);

const uri = (fsPath: string) => ({ fsPath, scheme: "file" }) as never;
const rulesIn = (folder: string): unknown => JSON.parse(readFileSync(join(folder, ".bmlrules.json"), "utf8"));
const leaveOut = (source?: never) => leaveOutOfChecksCommand(service, output, source);
const include = (source?: never) => includeInChecksCommand(output, source);

/** The user clicks the first button of every message. */
const clickFirstButton: Say = async (text, ...buttons) => {
  seen.messages.push(text);
  return buttons[0];
};

function inWorkspace(relative: string, text: string): string {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

beforeEach(() => {
  reset();
  for (const left of [".bmlrules.json", "Other", "loose"]) rmSync(join(root, left), { recursive: true, force: true });
  Object.assign(stub.window, { activeTextEditor: undefined, showInformationMessage: say, showErrorMessage: say });
  stub.workspace.getWorkspaceFolder = workspaceFolder;
});

test("the entry goes to the rules file in the environment's folder, for scripts, folders and loose scripts", async () => {
  await leaveOut(uri(write("developerTools/bmlLibrary/tax/tax.bml", "")));
  await leaveOut(uri(dirname(write("vendor/rates/rates.bml", ""))));
  await leaveOut(uri(write("scratch.bml", "")));
  assert.deepEqual(rulesIn(env), { leftOut: ["developerTools/bmlLibrary/tax/tax.bml", "vendor/rates/", "scratch.bml"] });
  assert.equal(existsSync(join(root, ".bmlrules.json")), false);
});

test("a folder with an environment marker, or with the CPQ folders, is an environment too", async () => {
  inWorkspace("Other/one/.bmlenv.json", '{ "customer": "Other", "environment": "one" }');
  await leaveOut(uri(inWorkspace("Other/one/vendor/a.bml", "")));
  await leaveOut(uri(inWorkspace("Other/two/developerTools/bmlLibrary/a/a.bml", "")));
  assert.deepEqual(rulesIn(join(root, "Other/one")), { leftOut: ["vendor/a.bml"] });
  assert.deepEqual(rulesIn(join(root, "Other/two")), { leftOut: ["developerTools/bmlLibrary/a/a.bml"] });
});

test("a script outside an environment, and an environment's own folder, go to the rules file of the workspace folder", async () => {
  await leaveOut(uri(inWorkspace("loose/a.bml", "")));
  await leaveOut(uri(env));
  assert.deepEqual(rulesIn(root), { leftOut: ["loose/a.bml", "Acme/DEV/"] });
  assert.equal(existsSync(join(env, ".bmlrules.json")), false);
});

test("a row of the Argano CPQ Explorer and the active script work as well", async () => {
  await leaveOut({ kind: "script", path: write("a/a.bml", "") } as never);
  stub.window.activeTextEditor = { document: { uri: uri(write("b/b.bml", "")) } };
  await leaveOut();
  assert.deepEqual(rulesIn(env), { leftOut: ["a/a.bml", "b/b.bml"] });
  await include();
  assert.deepEqual(rulesIn(env), { leftOut: ["a/a.bml"] });
});

test("the workspace folder, a file outside it, another kind of file and no file change nothing and say why", async () => {
  await leaveOut(uri(root));
  await leaveOut(uri(write("notes.txt", "")));
  await leaveOut();
  stub.workspace.getWorkspaceFolder = () => undefined;
  await leaveOut(uri(write("a.bml", "")));
  assert.equal(seen.messages.length, 4);
  assert.match(seen.messages[0], /workspace folder/);
  assert.deepEqual([root, env].map((folder) => existsSync(join(folder, ".bmlrules.json"))), [false, false]);
});

test("a rules file that cannot be read stays as it is, and the message can open it", async () => {
  const rules = write(".bmlrules.json", '{ "rules": { oops');
  stub.window.showErrorMessage = clickFirstButton;
  await leaveOut(uri(write("a.bml", "")));
  assert.equal(readFileSync(rules, "utf8"), '{ "rules": { oops');
  assert.match(seen.messages[0], /\.bmlrules\.json .*cannot be read/);
  const [command, opened] = seen.commands[0] as [string, { fsPath: string }];
  assert.deepEqual([command, opened.fsPath], ["vscode.open", rules]);
});

test("including a script of a left-out folder changes nothing until the user agrees to include the folder", async () => {
  const script = uri(write("vendor/a.bml", ""));
  write(".bmlrules.json", '{ "rules": { "syntax": "hint" }, "leftOut": ["vendor/"] }');
  await include(script);
  assert.match(seen.messages[0], /with its folder vendor\//);
  assert.deepEqual(rulesIn(env), { rules: { syntax: "hint" }, leftOut: ["vendor/"] });
  stub.window.showInformationMessage = clickFirstButton;
  await include(script);
  assert.deepEqual(rulesIn(env), { rules: { syntax: "hint" } });
});

test("including again finds the entry in the rules file of the workspace folder", async () => {
  inWorkspace(".bmlrules.json", '{ "leftOut": ["acme/dev/a.bml"] }');
  await include(uri(write("a.bml", "")));
  assert.deepEqual(rulesIn(root), { rules: {} });
});
