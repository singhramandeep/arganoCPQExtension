// A stand-in for the VS Code API over a temporary folder with one environment (Acme / DEV): two selected processes
// (alpha, gamma) and one that is not (beta). Import it before any module of src/client.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const NAMES = ["window", "workspace", "commands", "languages", "env", "ProgressLocation", "ConfigurationTarget", "Uri", "EventEmitter", "StatusBarAlignment", "ViewColumn", "lm", "TreeItem", "TreeItemCollapsibleState", "ThemeIcon", "ThemeColor", "FileDecoration", "CodeLens", "Range", "WorkspaceEdit"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

export const root = mkdtempSync(join(tmpdir(), "bml-explorer-"));
export const env = join(root, "Acme", "DEV");
export const preselected = { customer: "Acme", environmentName: "DEV" };
export const script = (process: string, name: string): string => `commerceAndDocuments/processDefinition/${process}/transaction/libraries/${name}/${name}.bml`;
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

const row = (processVarName: string) => ({ processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine" });
const uri = (fsPath: string) => ({ fsPath, scheme: "file" });

/** What the user saw and did. `reset()` empties it. */
export const seen = { messages: [] as string[], logs: [] as string[], clipboard: "", commands: [] as unknown[][], cancel: undefined as (() => void) | undefined };

const registered = new Map<string, (...args: unknown[]) => unknown>();
let settings: Record<string, unknown> = {};

export function reset(): void {
  rmSync(env, { recursive: true, force: true });
  mkdirSync(env, { recursive: true });
  Object.assign(seen, { messages: [], logs: [], clipboard: "", commands: [], cancel: undefined });
  settings = { customers: [{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", commerceProcesses: [row("alpha"), row("gamma")] }] }] };
}

export function write(relative: string, text: string): string {
  const path = join(env, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

export const read = (relative: string): string => readFileSync(join(env, relative), "utf8");

export const output = { appendLine: (line: string) => void seen.logs.push(line), error: () => undefined, info: () => undefined } as never;

const say = async (text: string): Promise<undefined> => void seen.messages.push(text);

function filesBelow(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)]));
}

(globalThis as Record<string, unknown>).vscodeStub = {
  window: {
    withProgress: (_options: unknown, run: (progress: unknown, token: unknown) => unknown) =>
      run({ report: () => undefined }, { onCancellationRequested: (listener: () => void) => { seen.cancel = listener; return { dispose: () => undefined }; }, isCancellationRequested: false }),
    showErrorMessage: say,
    showInformationMessage: say,
    showWarningMessage: async (text: string) => {
      seen.messages.push(text);
      return text.startsWith("Existing files") ? "Overwrite" : undefined;
    },
    setStatusBarMessage: (text: string) => void seen.messages.push(text),
    showInputBox: async () => undefined,
  },
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    textDocuments: [],
    onDidSaveTextDocument: () => ({ dispose: () => undefined }),
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => settings[key] ?? fallback, inspect: () => ({ globalValue: "never" }) }),
    getWorkspaceFolder: () => ({ uri: uri(root) }),
    findFiles: async () => filesBelow(root).filter((p) => /[\\/]metadata[\\/]/.test(p)).map(uri),
    openTextDocument: async (u: { fsPath: string }) => ({ uri: u, getText: () => readFileSync(u.fsPath, "utf8"), lineCount: readFileSync(u.fsPath, "utf8").split("\n").length, save: async () => true }),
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
      delete: async (u: { fsPath: string }) => rmSync(u.fsPath, { recursive: true }),
    },
  },
  commands: {
    registerCommand: (id: string, run: (...args: unknown[]) => unknown) => {
      registered.set(id, run);
      return { dispose: () => registered.delete(id) };
    },
    executeCommand: async (id: string, ...args: unknown[]) => {
      seen.commands.push([id, ...args]);
      return registered.get(id)?.(...args);
    },
  },
  languages: { getDiagnostics: () => [] },
  env: { clipboard: { writeText: async (text: string) => void (seen.clipboard = text) } },
  Uri: { file: uri, joinPath: (u: { fsPath: string }, ...parts: string[]) => uri(join(u.fsPath, ...parts)) },
  EventEmitter: class {
    event = (): void => undefined;
    fire = (): void => undefined;
  },
  WorkspaceEdit: class {
    path = "";
    text = "";
    replace(u: { fsPath: string }, _range: unknown, text: string): void {
      this.path = u.fsPath;
      this.text = text;
    }
  },
  Range: class {},
  ProgressLocation: { Notification: 1 },
  ConfigurationTarget: { Global: 1 },
  StatusBarAlignment: { Left: 1 },
  ViewColumn: { One: 1, Beside: -2 },
  lm: undefined,
  TreeItem: class {
    label: string;
    collapsibleState: number;
    constructor(label: string, collapsibleState: number) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
  ThemeColor: class {
    id: string;
    constructor(id: string) {
      this.id = id;
    }
  },
  ThemeIcon: class {
    id: string;
    color?: { id: string };
    constructor(id: string, color?: { id: string }) {
      this.id = id;
      this.color = color;
    }
  },
};
