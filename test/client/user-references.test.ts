// The walk of the references in BML: which scripts are read, and that nothing of it is written or logged.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { env, output, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import { groupKey, readGroup } from "../../src/shared/cpq-users.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { findUserReferences } = await import("../../src/client/user-references.ts");
const vscode = await import("vscode");

const service = new EnvironmentService({} as never, output);
const SALES = readGroup({ variableName: "sales", company: { loginName: "_host" } }, null)!;
const RULE = "Commerce Process/Alpha Quotes/Access Rule Action/Check.bml";
const CODE = 'return "sales";';

const find = () => findUserReferences(env, { groups: [SALES], users: [] }, service);
const places = async (): Promise<string[]> => ((await find()).groups.get(groupKey(SALES)) ?? []).map((r) => `${r.path.replace(/\\/g, "/").split("/DEV/")[1]}:${r.line}`);
const openDocuments = vscode.workspace.textDocuments as unknown as unknown[];

beforeEach(() => {
  reset();
  openDocuments.length = 0;
  write(".bmlenv.json", JSON.stringify({ customer: "Acme", environment: "DEV" }));
});

function allCode(files: Record<string, string>): void {
  const rows = Object.fromEntries(Object.keys(files).map((file) => [file, { location: file, added: "", modified: "" }]));
  write("all-code/all-code-index.json", JSON.stringify({ processes: { "Alpha Quotes": "alpha", "Beta Quotes": "beta" }, files: rows }));
  for (const [file, code] of Object.entries(files)) write(`all-code/${file}`, code);
}

test("downloaded code, All Code and the Open Workspace count, each script once and without unselected processes", async () => {
  write(script("alpha", "total"), CODE);
  write(script("beta", "hidden"), CODE);
  write("developerTools/bmlLibrary/trim/trim.bml", CODE);
  allCode({
    [RULE]: CODE,
    "Commerce Process/Beta Quotes/Access Rule Action/Hidden.bml": CODE,
    "Commerce Library Function/Alpha Quotes/Transaction/total.bml": CODE,
    "Configuration Price Amount/allEquipment/Price.bml": CODE,
  });
  write(`open-workspace/${RULE}`, `\n${CODE}`);
  assert.deepEqual(await places(), [
    "all-code/Configuration Price Amount/allEquipment/Price.bml:1",
    `${script("alpha", "total")}:1`,
    "developerTools/bmlLibrary/trim/trim.bml:1",
    `open-workspace/${RULE}:2`,
  ]);
  const { downloaded, serverScripts } = await find();
  assert.deepEqual([downloaded, serverScripts], [2, "counted"]);
});

test("the result says when All Code is missing or left out by the setting", async () => {
  write(script("alpha", "total"), CODE);
  assert.equal((await find()).serverScripts, "noAllCode");
  allCode({ [RULE]: CODE });
  await vscode.workspace.getConfiguration().update("argano.bml.globalWorkspace.countInAnalysis", false);
  assert.equal((await find()).serverScripts, "off");
  assert.deepEqual(await places(), [`${script("alpha", "total")}:1`]);
});

test("the text in an open editor counts, so that the line is right", async () => {
  const path = write(script("alpha", "total"), CODE);
  openDocuments.push({ uri: { scheme: "file", fsPath: path }, getText: () => `\n\n${CODE}` });
  assert.deepEqual(await places(), [`${script("alpha", "total")}:3`]);
});

test("another environment inside the folder is not searched", async () => {
  write(script("alpha", "total"), CODE);
  write("Acme/DEV2/.bmlenv.json", "{}");
  write(`Acme/DEV2/${script("alpha", "total")}`, CODE);
  assert.deepEqual(await places(), [`${script("alpha", "total")}:1`]);
});

test("nothing is written, logged or shown", async () => {
  write(script("alpha", "total"), CODE);
  const before = readdirSync(env, { recursive: true });
  await find();
  assert.deepEqual(readdirSync(env, { recursive: true }), before);
  assert.deepEqual([seen.logs, seen.messages], [[], []]);
});
