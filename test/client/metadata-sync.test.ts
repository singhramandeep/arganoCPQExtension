// Saves a script with a stand-in for the VS Code API and checks which metadata a server action sends.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createMetaTemplate, parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import { utilPath } from "../helpers/script.ts";

const NAMES = ["window", "workspace", "commands", "Uri", "ProgressLocation", "StatusBarAlignment", "ViewColumn", "EventEmitter", "WorkspaceEdit", "Range"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

const CODE = utilPath("demo");
const META = CODE.replace(/\.bml$/, "-meta.json");
const files = new Map<string, string>();
const uri = (fsPath: string) => ({ fsPath, scheme: "file" });
const script = { uri: uri(CODE), isDirty: false, getText: () => files.get(CODE) ?? "" };
let syncOnSaveSetting = true;
let save: (document: unknown) => void = () => undefined;

(globalThis as Record<string, unknown>).vscodeStub = {
  window: { showErrorMessage: async () => undefined },
  workspace: {
    textDocuments: [script],
    getConfiguration: () => ({ get: () => syncOnSaveSetting }),
    getWorkspaceFolder: () => ({}),
    onDidSaveTextDocument: (listener: typeof save) => ((save = listener), { dispose: () => undefined }),
    openTextDocument: async (u: { fsPath: string }) => ({ uri: u, lineCount: 1, getText: () => files.get(u.fsPath) ?? "", save: async () => true }),
    applyEdit: async (edit: { path: string; text: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 30)); // A slow write: the server action must wait for it.
      files.set(edit.path, edit.text);
      return true;
    },
    fs: {
      stat: async (u: { fsPath: string }) => {
        if (!files.has(u.fsPath)) throw new Error("missing");
      },
    },
  },
  commands: { registerCommand: () => ({ dispose: () => undefined }) },
  Uri: { file: uri, joinPath: () => uri("") },
  ProgressLocation: {},
  StatusBarAlignment: {},
  ViewColumn: {},
  EventEmitter: class {},
  Range: class {},
  WorkspaceEdit: class {
    path = "";
    text = "";
    replace(u: { fsPath: string }, _range: unknown, text: string): void {
      this.path = u.fsPath;
      this.text = text;
    }
  },
};

const { registerMetaCommands } = await import("../../src/client/commands/meta-commands.ts");
const { buildScriptUpload } = await import("../../src/client/commands/validate.ts");
const output = { appendLine: () => undefined } as never;
registerMetaCommands({ subscriptions: [] } as never, output, { isUnselected: () => false } as never);

const typeIn = (text: string | null | undefined): string | undefined => parseMeta(text ?? "").meta?.returnType;
const upload = () => buildScriptUpload(CODE, CODE.slice(CODE.indexOf("developerTools")), output);

beforeEach(() => {
  files.clear();
  files.set(CODE, "return 1.5;\n");
  files.set(META, serializeMeta(createMetaTemplate("util", "demo", "Demo")));
  script.isDirty = false;
  syncOnSaveSetting = true;
});

test("a server action right after a save waits for the metadata, so CPQ gets the new return type", async () => {
  save(script);
  assert.equal(typeIn((await upload())?.metaText), "Float");
  assert.equal(typeIn(files.get(META)), "Float");
});

test("a second save during the wait is waited for too", async () => {
  save(script);
  const sent = upload();
  await new Promise((resolve) => setTimeout(resolve, 10));
  files.set(CODE, "return true;\n");
  save(script);
  assert.equal(typeIn((await sent)?.metaText), "Boolean");
});

test("unsaved code is sent with matching metadata, and the file on disk is not changed", async () => {
  script.isDirty = true;
  assert.equal(typeIn((await upload())?.metaText), "Float");
  assert.equal(typeIn(files.get(META)), "String");
});

test("Validate all modified has the path with forward slashes and still finds the running sync and the unsaved code", async () => {
  const windowsPath = CODE.replaceAll("/", "\\");
  const document = { ...script, uri: uri(windowsPath) };
  (globalThis as unknown as { vscodeStub: { workspace: { textDocuments: unknown[] } } }).vscodeStub.workspace.textDocuments.push(document);
  document.isDirty = true;
  assert.equal(typeIn((await upload())?.metaText), "Float", "unsaved code");
  document.isDirty = false;
  const { trackMetadataSync } = await import("../../src/client/metadata-sync.ts");
  let done = false;
  void trackMetadataSync(windowsPath, async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    done = true;
  });
  await upload();
  assert.ok(done, "waited for the sync");
});

test("with the sync setting off, the metadata is sent as it is", async () => {
  syncOnSaveSetting = false;
  save(script);
  script.isDirty = true;
  assert.equal(typeIn((await upload())?.metaText), "String");
});
