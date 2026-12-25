// Starts the bundled language server over stdio and talks LSP to it, as the editor would.

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { StreamMessageReader, StreamMessageWriter, createMessageConnection } from "vscode-jsonrpc/node";
import type { MessageConnection } from "vscode-jsonrpc/node";
import { SKIPPED_CHECKS_REQUEST } from "../../src/shared/skipped-checks.ts";
import type { SkippedChecks } from "../../src/shared/skipped-checks.ts";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
let server: ChildProcess;
let connection: MessageConnection;
let workspace: string;
const diagnostics = new Map<string, { code: string; message: string }[]>();
const waiters: (() => void)[] = [];

function write(relative: string, text: string): string {
  const full = join(workspace, relative);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, text);
  return full;
}

async function waitForDiagnostics(uri: string, predicate: (d: { code: string }[]) => boolean): Promise<{ code: string; message: string }[]> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const current = diagnostics.get(uri);
    if (current !== undefined && predicate(current)) return current;
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
      setTimeout(resolve, 100);
    });
  }
  throw new Error(`no matching diagnostics for ${uri}: ${JSON.stringify(diagnostics.get(uri))}`);
}

async function open(path: string, text: string): Promise<string> {
  const uri = pathToFileURL(path).toString();
  await connection.sendNotification("textDocument/didOpen", { textDocument: { uri, languageId: "bml", version: 1, text } });
  return uri;
}

before(async () => {
  execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: projectRoot, stdio: "ignore" });
  workspace = mkdtempSync(join(tmpdir(), "bml-server-"));
  write("acme/dev/developerTools/bmlLibrary/helper/helper.bml", "return p;\n");
  write(
    "acme/dev/developerTools/bmlLibrary/helper/helper-meta.json",
    JSON.stringify({ name: "Helper", variableName: "helper", description: "Formats.", libraryFunctions: [], returnType: "String", parameters: [{ name: "p", type: "String" }] }),
  );
  write("acme/dev/developerTools/bmlLibrary/caller/caller-meta.json", JSON.stringify({ name: "Caller", variableName: "caller", description: "", libraryFunctions: [], returnType: "String", parameters: [] }));
  server = spawn(process.execPath, [join(projectRoot, "dist", "server.cjs"), "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
  connection = createMessageConnection(new StreamMessageReader(server.stdout!), new StreamMessageWriter(server.stdin!));
  connection.onNotification("textDocument/publishDiagnostics", (p: { uri: string; diagnostics: { code: string; message: string }[] }) => {
    diagnostics.set(p.uri, p.diagnostics);
    waiters.splice(0).forEach((w) => w());
  });
  connection.onRequest("workspace/configuration", () => [{}]);
  connection.onRequest("client/registerCapability", () => null);
  connection.listen();
  await connection.sendRequest("initialize", {
    processId: process.pid,
    rootUri: null,
    capabilities: { workspace: { configuration: true, didChangeConfiguration: { dynamicRegistration: true } } },
    workspaceFolders: [{ uri: pathToFileURL(workspace).toString(), name: "ws" }],
    initializationOptions: { resourcesPath: join(projectRoot, "resources") },
  });
  await connection.sendNotification("initialized", {});
});

after(async () => {
  try {
    await connection.sendRequest("shutdown");
    await connection.sendNotification("exit");
  } finally {
    connection.dispose();
    server.kill();
    rmSync(workspace, { recursive: true, force: true });
  }
});

const callerPath = () => join(workspace, "acme/dev/developerTools/bmlLibrary/caller/caller.bml");

test("opening a script publishes diagnostics that know about sibling libraries", async () => {
  const uri = await open(callerPath(), "x = util.helper(\"a\");\nreturn x + util.missing(1);\n");
  const result = await waitForDiagnostics(uri, (d) => d.some((x) => x.code === "unresolved-library"));
  const codes = result.map((d) => d.code).sort();
  assert.ok(codes.includes("undeclared-library"));
  assert.ok(codes.includes("unresolved-library"));
});

test("completion after util. lists the library with a snippet", async () => {
  const uri = await open(join(workspace, "acme/dev/developerTools/bmlLibrary/caller/other.bml"), "return util.\n");
  const items = (await connection.sendRequest("textDocument/completion", { textDocument: { uri }, position: { line: 0, character: 12 } })) as { label: string; insertText?: string }[];
  const helper = items.find((i) => i.label === "helper");
  assert.equal(helper?.insertText, "helper(${1:p})");
});

test("hover documents a library call from its metadata", async () => {
  const uri = pathToFileURL(callerPath()).toString();
  const hover = (await connection.sendRequest("textDocument/hover", { textDocument: { uri }, position: { line: 0, character: 11 } })) as { contents: { value: string } } | null;
  assert.match(hover?.contents.value ?? "", /util\.helper\(p: String\)/);
});

test("go to definition on a library call points at its script", async () => {
  const uri = pathToFileURL(callerPath()).toString();
  const locations = (await connection.sendRequest("textDocument/definition", { textDocument: { uri }, position: { line: 0, character: 11 } })) as { uri: string }[];
  assert.match(locations[0].uri, /helper\/helper\.bml$/);
});

test("inlay hints name the parameters of a library call", async () => {
  const uri = pathToFileURL(callerPath()).toString();
  const hints = (await connection.sendRequest("textDocument/inlayHint", { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } } })) as { label: string; position: { line: number; character: number } }[];
  assert.deepEqual(hints.map((h) => h.label), ["p:"]);
  assert.deepEqual(hints[0].position, { line: 0, character: "x = util.helper(".length });
});
test("formatting returns one edit for unformatted code", async () => {
  const uri = await open(join(workspace, "acme/dev/developerTools/bmlLibrary/caller/fmt.bml"), "x=1;y=2;\n");
  const edits = (await connection.sendRequest("textDocument/formatting", { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } })) as { newText: string }[];
  assert.equal(edits[0].newText, "x = 1;\ny = 2;\n");
});

test("a missing-metadata script gets a generate-metadata quick fix", async () => {
  const path = join(workspace, "acme/dev/developerTools/bmlLibrary/nometa/nometa.bml");
  mkdirSync(join(path, ".."), { recursive: true });
  const uri = await open(path, "return 1;\n");
  const diags = await waitForDiagnostics(uri, (d) => d.some((x) => x.code === "missing-metadata"));
  const lspDiagnostics = diags.map((d) => ({ ...d, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }));
  const actions = (await connection.sendRequest("textDocument/codeAction", {
    textDocument: { uri },
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    context: { diagnostics: lspDiagnostics },
  })) as { command: { command: string } }[];
  assert.ok(actions.some((a) => a.command.command === "argano.bml.generateMetadata"));
});

test("a duplicate declaration gets a quick fix that carries the edit, until the text changes", async () => {
  type Removal = { title: string; edit: { changes: Record<string, unknown[]> } };
  const uri = await open(join(workspace, "acme/dev/developerTools/bmlLibrary/caller/dup.bml"), "h = dict();\nh = dict();\nreturn h;\n");
  const found = (await waitForDiagnostics(uri, (d) => d.some((x) => x.code === "duplicate-declaration"))).filter((d) => d.code === "duplicate-declaration");
  const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } };
  const removals = async (): Promise<Removal[]> => {
    const actions = (await connection.sendRequest("textDocument/codeAction", { textDocument: { uri }, range, context: { diagnostics: found } })) as Removal[];
    return actions.filter((a) => a.title.startsWith("Remove the first declaration"));
  };
  const [fix] = await removals();
  assert.equal(fix.title, "Remove the first declaration of 'h' (line 1)");
  assert.deepEqual(fix.edit.changes[uri], [{ range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } }, newText: "" }]);
  await connection.sendNotification("textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ text: "a = 1;\nh = dict();\nh = dict();\nreturn h;\n" }] });
  assert.deepEqual(await removals(), []);
});

test("renaming a local variable edits every use", async () => {
  const uri = await open(join(workspace, "acme/dev/developerTools/bmlLibrary/caller/ren.bml"), "total = 1;\nreturn total;\n");
  const edit = (await connection.sendRequest("textDocument/rename", { textDocument: { uri }, position: { line: 0, character: 2 }, newName: "sum" })) as { changes: Record<string, unknown[]> };
  assert.equal(edit.changes[uri].length, 2);
});

test("the skipped checks list uses the unsaved text of an open editor, then the file again", async () => {
  const code = 'print "a"; //bml-ignore print-statement\n';
  const path = write("other/dev/developerTools/bmlLibrary/skip/skip.bml", code);
  const list = async (): Promise<{ path: string; line: number }[]> => {
    const answer = (await connection.sendRequest(SKIPPED_CHECKS_REQUEST, { folder: join(workspace, "other/dev") })) as SkippedChecks;
    return answer.ignoredWarnings.map((r) => ({ path: r.path, line: r.line }));
  };
  const uri = await open(path, `\n\n${code}`);
  assert.deepEqual(await list(), [{ path: "developerTools/bmlLibrary/skip/skip.bml", line: 3 }]);
  await connection.sendNotification("textDocument/didClose", { textDocument: { uri } });
  assert.deepEqual(await list(), [{ path: "developerTools/bmlLibrary/skip/skip.bml", line: 1 }]);
});

test("closing an editor without saving drops its unsaved text from the index (REVIEW.md B8)", async () => {
  const extraPath = write("acme/dev/developerTools/bmlLibrary/extra/extra.bml", "return \"saved\";\n");
  const extraUri = await open(extraPath, "return util.helper(\"unsaved\");\n");
  const callerUri = pathToFileURL(callerPath()).toString();
  const referencing = async (): Promise<string[]> => {
    const locations = (await connection.sendRequest("textDocument/references", {
      textDocument: { uri: callerUri },
      position: { line: 0, character: 11 },
      context: { includeDeclaration: false },
    })) as { uri: string }[] | null;
    return (locations ?? []).map((l) => l.uri);
  };
  // The server writes URIs in its own form (for example an encoded drive letter), so compare by file name.
  const mentionsExtra = (uris: string[]): boolean => uris.some((u) => u.endsWith("/extra/extra.bml"));
  assert.ok(mentionsExtra(await referencing()), "the unsaved call is indexed while the editor is open");
  await connection.sendNotification("textDocument/didClose", { textDocument: { uri: extraUri } });
  for (let attempt = 0; attempt < 20 && mentionsExtra(await referencing()); attempt++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!mentionsExtra(await referencing()), "after closing, the file on disk (no call) is what counts");
});
