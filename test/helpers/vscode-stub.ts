// A stand-in for the VS Code API over a temporary folder with one environment (Acme / DEV): two selected processes
// (alpha, gamma) and one that is not (beta). Import it before any module of src/client.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const NAMES = ["window", "workspace", "commands", "languages", "env", "ProgressLocation", "ConfigurationTarget", "Uri", "EventEmitter", "StatusBarAlignment", "ViewColumn", "lm", "extensions", "LanguageModelChatMessage", "TreeItem", "TreeItemCollapsibleState", "ThemeIcon", "ThemeColor", "FileDecoration", "CodeLens", "MarkdownString", "Range", "WorkspaceEdit", "QuickPickItemKind", "Position", "TabInputText", "TabInputTextDiff", "RelativePattern", "TextEditorSelectionChangeKind"];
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

/** A webview page the extension opened. `send` posts a message as the page script would. */
export interface OpenPage {
  viewType: string;
  title: string;
  html: () => string;
  posted: unknown[];
  send: (message: unknown) => Promise<void>;
  isOpen: boolean;
  shown: number;
  /** Another tab in front (`false`), this tab in front again, or only a change of focus (the same value again). */
  view: (visible: boolean) => Promise<void>;
  /** The user closes the tab. */
  close: () => void;
}

export const setting = (key: string): unknown => settings[key];

/** What the user saw and did. `reset()` empties it. */
export const seen = { messages: [] as string[], logs: [] as string[], clipboard: "", commands: [] as unknown[][], opened: [] as string[], pages: [] as OpenPage[], pick: undefined as string | undefined, accept: undefined as string | undefined, aiMode: "never", reply: undefined as string | Error | undefined, prompts: [] as string[], cancel: undefined as (() => void) | undefined };

const registered = new Map<string, (...args: unknown[]) => unknown>();
let settings: Record<string, unknown> = {};

export function reset(): void {
  rmSync(env, { recursive: true, force: true });
  mkdirSync(env, { recursive: true });
  Object.assign(seen, { messages: [], logs: [], clipboard: "", commands: [], opened: [], pages: [], pick: undefined, accept: undefined, aiMode: "never", reply: undefined, prompts: [], cancel: undefined });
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

const configurationListeners: ((event: unknown) => void)[] = [];
/** Tells the extension that a setting changed. */
export const settingsChanged = (): void => configurationListeners.forEach((run) => run({ affectsConfiguration: () => true }));

(globalThis as Record<string, unknown>).vscodeStub = {
  QuickPickItemKind: { Separator: -1, Default: 0 },
  window: {
    withProgress: (_options: unknown, run: (progress: unknown, token: unknown) => unknown) =>
      run({ report: () => undefined }, { onCancellationRequested: (listener: () => void) => { seen.cancel = listener; return { dispose: () => undefined }; }, isCancellationRequested: false }),
    showErrorMessage: say,
    showInformationMessage: async (text: string, ...rest: unknown[]) => {
      seen.messages.push(text);
      return rest.find((r) => r !== undefined && r === seen.accept);
    },
    showWarningMessage: async (text: string) => {
      seen.messages.push(text);
      return text.startsWith("Existing files") ? "Overwrite" : undefined;
    },
    setStatusBarMessage: (text: string) => void seen.messages.push(text),
    showInputBox: async () => undefined,
    showQuickPick: async (items: { label: string }[], options?: { canPickMany?: boolean }) => {
      const picked = items.filter((i) => seen.pick !== undefined && i.label.includes(seen.pick));
      return options?.canPickMany === true && picked.length > 0 ? picked : picked[0];
    },
    showTextDocument: async (document: { uri: { fsPath: string } }) => void seen.opened.push(document.uri.fsPath),
    createWebviewPanel: (viewType: string, title: string) => {
      let listener: (message: unknown) => unknown = () => undefined;
      const closed: (() => void)[] = [];
      const viewed: (() => unknown)[] = [];
      const page: OpenPage = {
        viewType,
        get title() {
          return panel.title;
        },
        html: () => panel.webview.html,
        posted: [],
        send: async (message) => void (await listener(message)),
        isOpen: true,
        shown: 1,
        view: async (visible) => {
          panel.visible = visible;
          for (const run of viewed) await run();
        },
        close: () => panel.dispose(),
      };
      const panel = {
        title,
        webview: {
          html: "",
          cspSource: "c",
          postMessage: async (message: unknown) => void page.posted.push(message),
          onDidReceiveMessage: (run: typeof listener) => {
            listener = run;
            return { dispose: () => undefined };
          },
        },
        onDidDispose: (run: () => void) => void closed.push(run),
        visible: true,
        onDidChangeViewState: (run: () => unknown) => void viewed.push(run),
        reveal: () => void page.shown++,
        dispose: () => {
          page.isOpen = false;
          for (const run of closed) run();
        },
      };
      seen.pages.push(page);
      return panel;
    },
  },
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    textDocuments: [],
    onDidSaveTextDocument: () => ({ dispose: () => undefined }),
    onDidChangeConfiguration: (run: (event: unknown) => void) => {
      configurationListeners.push(run);
      return { dispose: () => void configurationListeners.splice(configurationListeners.indexOf(run), 1) };
    },
    getConfiguration: () => ({ update: async (key: string, value: unknown) => void (settings[key] = value), get: (key: string, fallback?: unknown) => settings[key] ?? fallback, inspect: () => ({ globalValue: seen.aiMode }) }),
    getWorkspaceFolder: () => ({ uri: uri(root) }),
    findFiles: async () => filesBelow(root).filter((p) => /[\\/]metadata[\\/]/.test(p)).map(uri),
    openTextDocument: async (u: { fsPath: string }) => ({ uri: u, getText: () => readFileSync(u.fsPath, "utf8"), lineCount: readFileSync(u.fsPath, "utf8").split("\n").length, validatePosition: (at: unknown) => at, save: async () => true }),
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
  env: { appName: "Visual Studio Code", openExternal: async (target: string) => (seen.opened.push(target), true), clipboard: { writeText: async (text: string) => void (seen.clipboard = text) } },
  Uri: Object.assign(class { static [Symbol.hasInstance](value: unknown): boolean { return typeof (value as { fsPath?: unknown } | undefined)?.fsPath === "string"; } },
    { file: uri, parse: (text: string) => text, joinPath: (u: { fsPath: string }, ...parts: string[]) => uri(join(u.fsPath, ...parts)) }),
  MarkdownString: class {
    value = "";
    appendText = (text: string): void => void (this.value += text);
    appendCodeblock = (code: string): void => void (this.value += `\n\`\`\`\n${code}\n\`\`\`\n`);
  },
  EventEmitter: class {
    private readonly listeners = new Set<(value: unknown) => unknown>();
    event = (run: (value: unknown) => unknown): { dispose: () => void } => {
      this.listeners.add(run);
      return { dispose: () => void this.listeners.delete(run) };
    };
    fire = (value?: unknown): void => [...this.listeners].forEach((run) => run(value));
    dispose = (): void => this.listeners.clear();
  },
  WorkspaceEdit: class {
    path = "";
    text = "";
    replace(u: { fsPath: string }, _range: unknown, text: string): void {
      this.path = u.fsPath;
      this.text = text;
    }
    insert(u: { fsPath: string }, at: { line: number; character: number }, text: string): void {
      const lines = readFileSync(u.fsPath, "utf8").split("\n");
      lines[at.line] = lines[at.line].slice(0, at.character) + text + lines[at.line].slice(at.character);
      this.replace(u, null, lines.join("\n"));
    }
  },
  Range: class {},
  Position: class {
    line: number;
    character: number;
    constructor(line: number, character: number) {
      this.line = line;
      this.character = character;
    }
    translate(lines: number, characters: number): object {
      return { line: this.line + lines, character: this.character + characters };
    }
  },
  RelativePattern: class {},
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
  TabInputText: class {},
  TabInputTextDiff: class {},
  ProgressLocation: { Notification: 1 },
  ConfigurationTarget: { Global: 1 },
  StatusBarAlignment: { Left: 1 },
  ViewColumn: { One: 1, Two: 2, Active: -1, Beside: -2 },
  // One model that answers with `seen.reply`; without a reply there is no model.
  lm: { selectChatModels: async () => (seen.reply === undefined ? [] : [{ id: "m", name: "Model", vendor: "v", family: "f", sendRequest: async (messages: unknown[]) => { seen.prompts.push(String(messages[0])); if (seen.reply instanceof Error) throw seen.reply; return { text: [seen.reply] }; } }]) },
  extensions: { getExtension: () => undefined },
  LanguageModelChatMessage: { User: (text: string) => text },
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
