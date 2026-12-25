// The real Pre-Publish Check command and AI diagnostics tool, with a stand-in for the VS Code API.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { reset, seen, write } from "../helpers/vscode-stub.ts";

const { prePublishCheckCommand } = await import("../../src/client/commands/pre-publish.ts");
const { agentToolHandlers } = await import("../../src/client/ai-tools.ts");

interface Stub {
  workspace: { textDocuments: unknown[] };
  languages: { getDiagnostics: () => unknown[] };
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
const output = { appendLine: (line: string) => void seen.logs.push(line), show: () => undefined } as never;
const service = { isUnselected: () => false } as never;
const PRINT = 'print "a";\nreturn "";\n';

beforeEach(() => {
  reset();
  stub.workspace.textDocuments = [];
  stub.languages.getDiagnostics = () => [];
});

async function prePublish(...paths: string[]): Promise<void> {
  const tracker = { trackedDirtyFiles: async () => paths.map((bmlPath) => ({ bmlPath })), statusForPath: async () => "clean" };
  await prePublishCheckCommand(service, output, tracker as never);
}

test("the Pre-Publish Check skips the left-out files and says how many", async () => {
  write(".bmlrules.json", '{ "leftOut": ["vendor/"] }');
  await prePublish(write("own/own.bml", 'return "";\n'), write("vendor/a/a.bml", PRINT), write("vendor/b/b.bml", PRINT));
  assert.deepEqual(seen.messages, ["Pre-Publish Check passed for 1 file(s). Ready to publish. 2 left-out files were skipped."]);
  assert.ok(!seen.logs.join("\n").includes("print-statement"), seen.logs.join("\n"));
});

test("the Pre-Publish Check does not say that it passed when every file is left out", async () => {
  write(".bmlrules.json", '{ "leftOut": ["vendor/a/a.bml"] }');
  await prePublish(write("vendor/a/a.bml", PRINT));
  assert.equal(seen.messages.length, 1);
  assert.match(seen.messages[0], /^Pre-Publish Check did not check anything/);
  assert.doesNotMatch(`${seen.messages[0]}\n${seen.logs.join("\n")}`, /passed|ready to publish/i);
});

async function aiDiagnostics(path: string): Promise<{ leftOut?: boolean; problems: unknown[]; note: string }> {
  stub.workspace.textDocuments = [{ uri: { fsPath: path } }];
  return JSON.parse(await agentToolHandlers({ service, output } as never).argano_bml_get_diagnostics({ filePath: path }));
}

test("the AI diagnostics tool says that a file is left out instead of free of problems", async () => {
  write(".bmlrules.json", '{ "leftOut": ["vendor/"] }');
  const vendor = await aiDiagnostics(write("vendor/a/a.bml", PRINT));
  assert.equal(vendor.leftOut, true);
  assert.match(vendor.note, /left out of the checks/);
  assert.doesNotMatch(vendor.note, /No local problems/);
  const own = await aiDiagnostics(write("own/own.bml", PRINT));
  assert.equal(own.leftOut, undefined);
  assert.match(own.note, /No local problems/);
});

test("the AI diagnostics tool still lists the syntax errors of a left-out file", async () => {
  write(".bmlrules.json", '{ "leftOut": ["vendor/"] }');
  stub.languages.getDiagnostics = () => [{ range: { start: { line: 2, character: 4 } }, severity: 0, source: "bml", message: "Expected ';'" }];
  const vendor = await aiDiagnostics(write("vendor/a/a.bml", "x = 1"));
  assert.equal(vendor.problems.length, 1);
  assert.equal(vendor.leftOut, true);
  assert.match(vendor.note, /left out of the checks/);
});
