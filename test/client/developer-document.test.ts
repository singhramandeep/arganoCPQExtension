// Drives "Create Developer Document" with a stand-in for the VS Code API and a stand-in AI model.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { LibraryUse } from "../../src/shared/library-users.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const NAMES = ["window", "workspace", "commands", "languages", "lm", "extensions", "Uri", "Range", "WorkspaceEdit", "ProgressLocation", "ConfigurationTarget", "EventEmitter", "StatusBarAlignment", "ViewColumn", "ThemeIcon", "ThemeColor", "LanguageModelChatMessage"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

const root = mkdtempSync(join(tmpdir(), "bml-devdoc-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const env = join(root, "Acme", "DEV");
const CODE = "// Total\ntotal = price_t * 2;\n\nreturn string(total);\n";
const REPLY = JSON.stringify({
  overview: "Doubles the price.",
  returnFormat: "The total as text",
  segments: [
    { startLine: 1, category: "Initializations & State Flags", title: "Total", whatItDoes: ["Doubles it"], intent: [], edgeCases: [], dependsOn: [], feedsInto: [2] },
    { startLine: 4, category: "Output Assembly & Return Formatting", title: "Reply", whatItDoes: ["Returns it"], intent: [], edgeCases: [], dependsOn: [1], feedsInto: [] },
  ],
  watchOuts: [],
});

let sent: string[] = [];
let replies: string[] = [];
let answer: string | undefined;
let messages: string[] = [];
let previews: string[] = [];
/** What the Script panel was asked to show. */
let shown: string[] = [];
let unsaved: string[] = [];
let pick = true;
/** The answer to "What should the document say about them?" */
let choice: string | undefined;
class StubUri {
  scheme = "file";
  fsPath: string;
  constructor(fsPath: string) {
    this.fsPath = fsPath;
  }
  static file = (fsPath: string): StubUri => new StubUri(fsPath);
  static joinPath = (base: StubUri, ...parts: string[]): StubUri => new StubUri(join(base.fsPath, ...parts));
}
const uri = StubUri.file;
const model = {
  id: "test",
  name: "Test Model",
  vendor: "test",
  family: "test",
  maxInputTokens: 100_000,
  sendRequest: async (prompt: { content: string }[]) => {
    sent.push(prompt[0].content);
    const text = replies.shift() ?? REPLY;
    return { text: (async function* () { yield text; })(), stream: (async function* () { yield { value: text }; })() };
  },
};
const say = async (text: string): Promise<string | undefined> => {
  messages.push(text);
  return answer;
};

(globalThis as Record<string, unknown>).vscodeStub = {
  EventEmitter: class {
    event = (): void => undefined;
    fire = (): void => undefined;
  },
  window: {
    activeTextEditor: undefined,
    withProgress: (_options: unknown, run: (progress: unknown, token: unknown) => unknown) => run({ report: () => undefined }, { onCancellationRequested: () => ({ dispose: () => undefined }), isCancellationRequested: false }),
    showErrorMessage: say,
    showInformationMessage: say,
    showWarningMessage: say,
    showQuickPick: async (items: { id?: string; model?: { id: string } | null }[]) => (items[0].id !== undefined ? items.find((i) => i.id === choice) : pick ? items.find((i) => i.model?.id === "test") : undefined),
    showTextDocument: async () => undefined,
  },
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    textDocuments: [],
    getConfiguration: () => ({ get: (_key: string, fallback?: unknown) => fallback, inspect: () => ({ globalValue: "ask" }) }),
    openTextDocument: async (target: { fsPath?: string; content?: string }) => {
      if (target.content !== undefined) unsaved.push(target.content);
      const path = target.fsPath ?? "";
      return { uri: target, isDirty: false, getText: () => target.content ?? readFileSync(path, "utf8"), positionAt: (n: number) => n, save: async () => true };
    },
    applyEdit: async (edit: { path: string; text: string }) => {
      writeFileSync(edit.path, edit.text);
      return true;
    },
    fs: {
      createDirectory: async (u: { fsPath: string }) => void mkdirSync(u.fsPath, { recursive: true }),
      writeFile: async (u: { fsPath: string }, data: Uint8Array) => {
        mkdirSync(dirname(u.fsPath), { recursive: true });
        writeFileSync(u.fsPath, data);
      },
      readFile: async (u: { fsPath: string }) => readFileSync(u.fsPath),
      stat: async (u: { fsPath: string }) => statSync(u.fsPath),
    },
  },
  commands: { executeCommand: async (_command: string, target: { fsPath: string }) => void previews.push(target?.fsPath) },
  languages: { getDiagnostics: () => [] },
  lm: { selectChatModels: async () => [model] },
  Uri: StubUri,
  extensions: { getExtension: () => undefined },
  Range: class {},
  WorkspaceEdit: class {
    path = "";
    text = "";
    replace(u: { fsPath: string }, _range: unknown, text: string): void {
      this.path = u.fsPath;
      this.text = text;
    }
  },
  ProgressLocation: { Notification: 1 },
  ConfigurationTarget: { Global: 1 },
  LanguageModelChatMessage: { User: (content: string) => ({ content }) },
};

const { createDeveloperDocumentCommand } = await import("../../src/client/commands/developer-document.ts");
const { connectPanel } = await import("../../src/client/panel-link.ts");

const output = { appendLine: () => undefined } as never;
let unselected = false;
let use: LibraryUse = { usedBy: null, uses: [] };
const deps = { service: { isUnselected: () => unselected }, output, state: { get: () => undefined, update: async () => undefined }, libraryUse: async () => use } as never;
const script = join(env, "commerceAndDocuments", "processDefinition", "quote", "transaction", "libraries", "sum_c", "sum_c.bml");
const documentPath = join(env, "bml-developer-docs", "quote", "sum_c.md");
const run = (path = script): Promise<void> => createDeveloperDocumentCommand(deps, { path });

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  write(script, CODE);
  [sent, replies, messages, previews, unsaved, shown] = [[], [], [], [], [], []];
  connectPanel({ open: async (_uri, tab) => void shown.push(`open ${tab}`), ready: async (_uri, tab) => void shown.push(`ready ${tab}`) });
  answer = undefined;
  pick = true;
  unselected = false;
  use = { usedBy: null, uses: [] };
  choice = undefined;
});

test("the document is saved in the environment's document folder and shown", async () => {
  await run();
  assert.equal(sent.length, 1);
  const text = readFileSync(documentPath, "utf8");
  assert.match(text, /^# Developer document: sum_c/);
  assert.match(text, /```bml\n\/\/ Total\ntotal = price_t \* 2;\n```/);
  assert.match(text, /Test Model/);
  assert.deepEqual([shown, previews], [["ready document"], []], "the Document tab, not a preview");
  assert.deepEqual(messages, []);
});

test("the code of a called library goes to the model only when the user chooses it, and real calls never go", async () => {
  const round = join(env, "developerTools", "bmlLibrary", "round2", "round2.bml");
  const caller = join(env, "developerTools", "bmlLibrary", "caller", "caller.bml");
  write(round, "return secretRounding;");
  write(caller, "\nresult = commerce.sum_c(realCallMarker);");
  use = { usedBy: { users: [{ path: caller, name: "caller", location: "Util", lines: [2] }], hidden: 0, rules: "counted" }, uses: [{ kind: "util", name: "round2", path: round }] };
  await run();
  assert.equal(sent.length, 0, "no answer sends nothing");
  const note = { name: "util.round2", whatItDoes: "Rounds.", howItIsUsed: "At the end." };
  choice = "code";
  replies = [JSON.stringify({ ...JSON.parse(REPLY), libraries: [note] })];
  await run();
  assert.match(sent[0], /secretRounding/);
  assert.doesNotMatch(sent[0], /realCallMarker/);
  const markdown = readFileSync(documentPath, "utf8");
  assert.match(markdown, /## How to use it[\s\S]*realCallMarker[\s\S]*## Libraries used[\s\S]*Rounds\./);
  assert.match(markdown, /\(\.\.\/\.\.\/developerTools\/bmlLibrary\/caller\/caller\.bml\)/);
  rmSync(documentPath);
  [choice, sent] = ["leaveOut", []];
  await run();
  assert.doesNotMatch(sent[0], /secretRounding|Libraries the script calls/);
  assert.doesNotMatch(readFileSync(documentPath, "utf8"), /## Libraries used/);
});

test("an existing document is replaced only after a yes, and nothing is sent before that", async () => {
  write(documentPath, "my notes");
  await run();
  assert.match(messages[0], /already exists/);
  assert.deepEqual(sent, []);
  assert.equal(readFileSync(documentPath, "utf8"), "my notes");
  answer = "Open Existing";
  await run();
  assert.deepEqual(sent, []);
  assert.deepEqual([shown, previews], [["open document"], []]);
  answer = "Replace";
  await run();
  assert.match(readFileSync(documentPath, "utf8"), /^# Developer document/);
});

test("nothing is sent for an unselected process, or when no model is picked", async () => {
  unselected = true;
  await run();
  assert.match(messages[0], /not selected/);
  unselected = false;
  pick = false;
  await run();
  assert.deepEqual(sent, []);
  assert.ok(!existsSync(documentPath));
});

test("a reply that cannot be used is asked for once more, then nothing is saved", async () => {
  replies = ["no json", REPLY];
  await run();
  assert.equal(sent.length, 2);
  assert.ok(existsSync(documentPath));
  rmSync(documentPath);
  replies = ["no json", "still none"];
  await run();
  assert.match(messages.at(-1) ?? "", /could not be used/);
  assert.ok(!existsSync(documentPath));
});

test("the document of a script outside an environment opens unsaved", async () => {
  const loose = join(root, "loose.bml");
  write(loose, CODE);
  await run(loose);
  assert.match(unsaved[0] ?? "", /^# Developer document: loose/);
});
