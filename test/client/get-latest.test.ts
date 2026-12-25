// The real Get Latest from CPQ command on real files, with a stand-in for the VS Code API and a fake CPQ server.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, root, script, seen, setting, write } from "../helpers/vscode-stub.ts";
import { createZip } from "../../src/shared/zip.ts";

const { getLatestCommand } = await import("../../src/client/commands/get-latest.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { ValidationTracker } = await import("../../src/client/validation-tracker.ts");
const { generateLibraryDirectory } = await import("../../src/client/library-directory.ts");

type Say = (text: string, ...rest: unknown[]) => Promise<unknown>;
interface Doc {
  uri: { fsPath: string; scheme: string };
  isDirty: boolean;
  lineCount: number;
  getText: () => string;
  save: () => Promise<boolean>;
}
interface Stub {
  window: { activeTextEditor?: unknown; showWarningMessage: Say };
  workspace: { textDocuments: Doc[]; applyEdit: (edit: { path: string; text: string }) => Promise<boolean>; openTextDocument: (uri: { fsPath: string }) => Promise<unknown> };
  Uri: Record<string, unknown>;
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
stub.Uri.from = (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` });
const { applyEdit, openTextDocument } = stub.workspace;
const say = stub.window.showWarningMessage;

const UTIL = "developerTools/bmlLibrary";
const TAX = `${UTIL}/tax/tax.bml`;
const META = `${UTIL}/tax/tax-meta.json`;
const OTHER = `${UTIL}/other/other.bml`;
const meta = (description: string): string => JSON.stringify({ name: "tax", variableName: "tax", description, libraryFunctions: [], returnType: "String", parameters: [] });

const realFetch = globalThis.fetch;
let requests: string[] = [];
let stored: Record<string, unknown> = {};
let service: InstanceType<typeof EnvironmentService>;
let tracker: InstanceType<typeof ValidationTracker>;
/** The button the user clicks in the question about local changes. */
let answer: string | undefined;

function cpqHas(files: Record<string, string>): void {
  const zip = createZip(Object.entries(files).map(([path, text]) => ({ path, data: new TextEncoder().encode(text) })));
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests.push(String(input));
    return new Response(new Uint8Array(zip));
  }) as typeof fetch;
}

const newTracker = (): InstanceType<typeof ValidationTracker> =>
  new ValidationTracker({ get: (key: string, fallback: unknown) => stored[key] ?? fallback, update: async (key: string, value: unknown) => void (stored[key] = structuredClone(value)) } as never, service);
const run = (source: unknown = { kind: "script", path: join(env, TAX) }): Promise<void> => getLatestCommand({ service, output, tracker }, source as never);
const words = async (relative: string): Promise<string> => (await tracker.shownStatus(join(env, relative)))?.words ?? "";

beforeEach(() => {
  reset();
  requests = [];
  stored = {};
  answer = undefined;
  service = new EnvironmentService({ get: async () => "secret" } as never, output);
  tracker = newTracker();
  stub.workspace.textDocuments = [];
  stub.window.activeTextEditor = undefined;
  stub.window.showWarningMessage = async (text) => {
    seen.messages.push(text);
    return text.includes("has changes on this computer") ? answer : undefined;
  };
  write(TAX, 'return "old";\n');
  write(META, meta("Old."));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  stub.window.showWarningMessage = say;
  Object.assign(stub.workspace, { applyEdit, openTextDocument });
});

/** The state after a full download of these texts. */
const downloaded = (): Promise<void> => tracker.recordDownloadedBatch(env, [{ bmlPath: join(env, TAX), bmlText: read(TAX), metaText: read(META) }], "DEV");

test("without local changes the library is replaced, and nothing else is", async () => {
  await downloaded();
  write(OTHER, "return 1;\n");
  write(script("alpha", "tax_c"), "return 2;\n");
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New."), [OTHER]: "return 100;\n", [`${UTIL}/fresh/fresh.bml`]: "return 3;\n", [script("alpha", "tax_c")]: "return 200;\n" });
  await run();
  assert.equal(read(TAX), 'return "new";\n');
  assert.equal(read(META), meta("New."));
  assert.equal(read(OTHER), "return 1;\n");
  assert.equal(read(script("alpha", "tax_c")), "return 2;\n");
  assert.equal(existsSync(join(env, UTIL, "fresh")), false);
  assert.deepEqual(requests, ["https://dev.example.com/rest/v19/adminMeta"]);
  assert.deepEqual(seen.messages, ["tax is now the version of Acme / DEV."]);
  assert.match(await words(TAX), /Same as CPQ/);
});

test("it uses the REST version of the environment, and works on production", async () => {
  Object.assign((setting("customers") as { environments: object[] }[])[0].environments[0], { type: "prod", restVersion: 17 });
  await downloaded();
  cpqHas({ [TAX]: 'return "new";\n' });
  await run();
  assert.deepEqual(requests, ["https://dev.example.com/rest/v17/adminMeta"]);
  assert.equal(read(TAX), 'return "new";\n');
  assert.equal(read(META), meta("Old."), "a download without a Meta file leaves the local one");
});

test("local changes are kept on Cancel and replaced on Replace", async () => {
  await downloaded();
  write(TAX, 'return "mine";\n');
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New.") });
  const before = await words(TAX);
  await run();
  assert.equal(read(TAX), 'return "mine";\n');
  assert.equal(read(META), meta("Old."));
  assert.deepEqual(seen.messages, ["tax has changes on this computer that are not saved to CPQ."]);
  assert.equal(await words(TAX), before);

  answer = "Replace";
  await run();
  assert.equal(read(TAX), 'return "new";\n');
});

test("a library that this computer knows nothing about is asked for, not replaced", async () => {
  cpqHas({ [TAX]: 'return "new";\n' });
  await run();
  assert.equal(read(TAX), 'return "old";\n');
  assert.match(seen.messages[0], /has changes on this computer/);
});

test("Show Differences compares the code, or the Meta file when only that differs, and replaces only after Replace", async () => {
  await downloaded();
  write(TAX, 'return "mine";\n');
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New.") });
  answer = "Show Differences";
  seen.accept = "Keep Mine";
  await run();
  type Side = { scheme: string; path: string };
  const [id, left, right, title] = seen.commands[0] as [string, Side, Side, string];
  assert.deepEqual([id, title], ["vscode.diff", "tax.bml: Acme / DEV ↔ this computer"]);
  for (const side of [left, right]) assert.deepEqual([side.scheme, side.path.split("/").at(-1)], ["argano-bml-cpq-version", "tax.bml"], "both sides are read-only");
  assert.notEqual(left.path, right.path);
  assert.equal(read(TAX), 'return "mine";\n');

  write(TAX, 'return "new";\n');
  write(META, meta("Mine."));
  seen.accept = "Replace";
  await run();
  assert.equal(seen.commands.length, 2);
  assert.match(String(seen.commands[1][3]), /^tax-meta\.json: /);
  assert.equal(read(META), meta("New."));
});

test("a second click while the question is open says so, and starts nothing", async () => {
  await downloaded();
  write(TAX, 'return "mine";\n');
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New.") });
  let close: (answer: undefined) => void = () => undefined;
  const asked = new Promise<void>((shown) => {
    stub.window.showWarningMessage = (text) => {
      seen.messages.push(text);
      shown();
      return new Promise((resolve) => (close = resolve));
    };
  });
  const first = run();
  await asked;
  const sent = requests.length;
  await run();
  assert.match(seen.messages.at(-1) ?? "", /already running for tax.*Replace or Keep Mine/);
  assert.equal(requests.length, sent);
  close(undefined);
  await first;
});

test("typing that is not saved counts as a local change and is replaced in the editor too", async () => {
  await downloaded();
  let typed = 'return "typing";\n';
  const doc: Doc = {
    uri: { fsPath: join(env, TAX), scheme: "file" },
    isDirty: true,
    lineCount: 2,
    getText: () => typed,
    save: async () => {
      doc.isDirty = false;
      writeFileSync(join(env, TAX), typed);
      return true;
    },
  };
  stub.workspace.textDocuments = [doc];
  stub.workspace.openTextDocument = async (uri) => (uri.fsPath === doc.uri.fsPath ? doc : openTextDocument(uri));
  stub.workspace.applyEdit = async (edit) => {
    typed = edit.text;
    return true;
  };
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New.") });
  await run();
  assert.equal(typed, 'return "typing";\n');
  assert.equal(doc.isDirty, true);
  answer = "Replace";
  await run();
  assert.equal(typed, 'return "new";\n');
  assert.equal(doc.isDirty, false);
  assert.equal(read(TAX), 'return "new";\n');
});

test("open editors show the new text at once, also a Meta file that saving the script updates, so the next run asks nothing", async () => {
  await downloaded();
  // VS Code notices a change on disk only after a moment; until then an open document keeps its text.
  const shown: Record<string, string> = { [TAX]: read(TAX), [META]: read(META) };
  const docOf = (relative: string, onSave: () => void): Doc => ({
    uri: { fsPath: join(env, relative), scheme: "file" },
    isDirty: false,
    lineCount: 2,
    getText: () => shown[relative],
    save: async () => {
      writeFileSync(join(env, relative), shown[relative]);
      onSave();
      return true;
    },
  });
  const docs = [docOf(META, () => undefined), docOf(TAX, () => (shown[META] = "{ updated on save }"))];
  stub.workspace.textDocuments = docs;
  stub.workspace.openTextDocument = async (uri) => docs.find((doc) => doc.uri.fsPath === uri.fsPath) ?? openTextDocument(uri);
  stub.workspace.applyEdit = async (edit) => {
    shown[edit.path.endsWith(".bml") ? TAX : META] = edit.text;
    return true;
  };
  for (const text of ['return "new";\n', 'return "newer";\n']) {
    cpqHas({ [META]: meta("New."), [TAX]: text });
    seen.messages.length = 0;
    await run();
    assert.deepEqual(seen.messages, ["tax is now the version of Acme / DEV."]);
    assert.deepEqual(shown, { [TAX]: text, [META]: meta("New.") });
    assert.deepEqual([read(TAX), read(META)], [text, meta("New.")]);
    assert.equal(await words(TAX), "Same as CPQ");
  }
});

test("a library that CPQ no longer has is reported and stays as it is", async () => {
  await downloaded();
  cpqHas({ [OTHER]: "return 1;\n" });
  await run();
  assert.equal(read(TAX), 'return "old";\n');
  assert.deepEqual(seen.messages, ["Acme / DEV no longer has tax. The files on this computer are not changed."]);
  assert.equal(tracker.serverPresenceOf(join(env, TAX)), "absent");
});

test("the same version changes no file and sets the status", async () => {
  cpqHas({ [TAX]: 'return "old";\r\n', [META]: meta("Old.") });
  await run();
  assert.equal(read(TAX), 'return "old";\n');
  assert.deepEqual(seen.messages, ["tax is already the version of Acme / DEV."]);
  assert.match(await words(TAX), /Same as CPQ/);
});

test("getting one library does not make the other scripts of the environment look new, also after a restart", async () => {
  write(OTHER, "return 1;\n");
  const before = await words(OTHER);
  cpqHas({ [TAX]: 'return "old";\n', [META]: meta("Old.") });
  await run();
  assert.equal(await words(OTHER), before);
  tracker = newTracker();
  assert.equal(await words(OTHER), before);
  assert.match(await words(TAX), /Same as CPQ/);
});

test("only a Util library of an environment can be fetched, and a failed request changes nothing", async () => {
  cpqHas({});
  await run({ path: write(script("alpha", "tax_c"), "return 2;\n") });
  await run({ path: join(root, "loose.bml") });
  await getLatestCommand({ service, output, tracker });
  assert.deepEqual(requests, []);
  assert.equal(seen.messages.filter((m) => m.startsWith("Get Latest from CPQ works for a Util library")).length, 3);
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  await run();
  assert.match(seen.messages.at(-1) ?? "", /Get Latest from CPQ failed: .*HTTP 404.*Refresh list/);
  assert.equal(read(TAX), 'return "old";\n');
});

test("only the fetched library gets a new AI summary", async () => {
  write(OTHER, "return 1;\n");
  write(`${UTIL}/other/other-meta.json`, meta("Other."));
  await generateLibraryDirectory(env, "Acme / DEV", output, null);
  const directory = "metadata/library-directory.md";
  await downloaded();
  // `other` changed as well, but it is not the library that is fetched.
  write(OTHER, "return 2;\n");
  const row = (name: string): string => read(directory).split("\n").find((l) => l.startsWith("|") && l.includes(`/${name}/`)) ?? "";
  const otherBefore = row("other");
  assert.notEqual(otherBefore, "");
  Object.assign(seen, { aiMode: "always", reply: "Computes the new tax." });
  cpqHas({ [TAX]: 'return "new";\n', [META]: meta("New.") });
  await run();
  assert.match(row("tax"), /Computes the new tax/);
  assert.equal(row("other"), otherBefore);
  assert.equal(seen.prompts.length, 1);
  await generateLibraryDirectory(env, "Acme / DEV", output, null);
  assert.equal(seen.prompts.length, 2, "the next full update still sees that the other one changed");
});

test("an environment without a library directory or usage file does not get one", async () => {
  await downloaded();
  cpqHas({ [TAX]: 'return "new";\n' });
  await run();
  assert.equal(existsSync(join(env, "metadata")), false);
});
