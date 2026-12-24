// Drives the Script status through the tracker and the Explorer tree on real files, with a stand-in for the VS Code API.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAMES = ["window", "workspace", "commands", "languages", "Uri", "EventEmitter", "TreeItem", "TreeItemCollapsibleState", "ThemeIcon", "ThemeColor", "FileDecoration", "CodeLens", "Range", "StatusBarAlignment", "ConfigurationTarget"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

const root = mkdtempSync(join(tmpdir(), "bml-status-"));
const env = join(root, "Acme", "DEV");
const uri = (fsPath: string) => ({ fsPath, scheme: "file" });
const settings = { customers: [{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", commerceProcesses: [{ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine" }] }] }] };
let openDocuments: { uri: { fsPath: string }; getText: () => string }[] = [];

class ThemeColor {
  id: string;
  constructor(id: string) {
    this.id = id;
  }
}

(globalThis as Record<string, unknown>).vscodeStub = {
  window: {},
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    get textDocuments() {
      return openDocuments;
    },
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => (settings as Record<string, unknown>)[key] ?? fallback }),
  },
  commands: {},
  languages: { getDiagnostics: () => [] },
  Uri: { file: uri },
  EventEmitter: class {
    event = (): void => undefined;
    fire = (): void => undefined;
  },
  TreeItem: class {
    label: string;
    constructor(label: string) {
      this.label = label;
    }
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
  ThemeIcon: class {
    id: string;
    color?: ThemeColor;
    constructor(id: string, color?: ThemeColor) {
      this.id = id;
      this.color = color;
    }
  },
  ThemeColor,
  FileDecoration: class {
    badge: string;
    tooltip: string;
    color: ThemeColor;
    constructor(badge: string, tooltip: string, color: ThemeColor) {
      this.badge = badge;
      this.tooltip = tooltip;
      this.color = color;
    }
  },
  CodeLens: class {},
  Range: class {},
  StatusBarAlignment: {},
  ConfigurationTarget: {},
};

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { ValidationTracker } = await import("../../src/client/validation-tracker.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");

const output = { appendLine: () => undefined, error: () => undefined, info: () => undefined } as never;
const service = new EnvironmentService({ get: async () => undefined } as never, output);
const resources = fileURLToPath(new URL("../../resources", import.meta.url));

let stored: Record<string, unknown> = {};
const memento = { get: (key: string, fallback: unknown) => stored[key] ?? fallback, update: async (key: string, value: unknown) => void (stored[key] = structuredClone(value)) } as never;
const newTracker = (): InstanceType<typeof ValidationTracker> => new ValidationTracker(memento, service);
let tracker = newTracker();

const util = (name: string): string => join(env, "developerTools", "bmlLibrary", name, `${name}.bml`);
const commerce = (process: string, name: string): string => join(env, "commerceAndDocuments", "processDefinition", process, "transaction", "libraries", name, `${name}.bml`);

function write(path: string, text: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

const download = (path: string, text: string): Promise<void> => tracker.recordDownloadedBatch([{ bmlPath: write(path, text), bmlText: text, metaText: null }], "DEV");
const send = (action: "validate" | "save" | "deploy", path: string, text: string, reason?: string): Promise<void> =>
  tracker.recordResult({ action, bmlPath: path, bmlText: text, metaText: null, envName: "DEV", passed: reason === undefined, reason });

async function look(path: string): Promise<string> {
  const shown = (await tracker.provideFileDecoration(uri(path) as never)) as unknown as { badge: string; color: ThemeColor } | undefined;
  return shown === undefined ? "none" : `${shown.badge} ${shown.color.id}`;
}

beforeEach(() => {
  rmSync(env, { recursive: true, force: true });
  stored = {};
  openDocuments = [];
  tracker = newTracker();
});
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

test("a new script goes from N to a green check mark, one server action at a time", async () => {
  await download(util("old"), "return 1;");
  const path = write(util("fresh"), 'return "";');
  assert.equal(await look(path), "N charts.orange");
  await send("validate", path, 'return "";', "line 1: bad");
  assert.equal(await look(path), "N! charts.red");
  await send("validate", path, 'return "";');
  assert.equal(await look(path), "NV charts.blue");
  await send("save", path, 'return "";');
  assert.equal(await look(path), "NS charts.purple");
  await send("deploy", path, 'return "";');
  assert.equal(await look(path), "✓ charts.green");
});

test("a downloaded script shows M after an edit, also one that is not saved to disk yet, and undoing brings the check mark back", async () => {
  const path = util("old");
  await download(path, "return 1;");
  assert.equal(await look(path), "✓ charts.green");
  openDocuments = [{ uri: uri(path), getText: () => "return 2;" }];
  assert.equal(await look(path), "M charts.orange");
  openDocuments = [];
  write(path, "return 22;");
  assert.equal(await look(path), "M charts.orange");
  write(path, "return 1;");
  assert.equal(await look(path), "✓ charts.green");
});

test("the status survives a restart", async () => {
  const path = util("old");
  await download(path, "return 1;");
  await send("save", path, "return 1;");
  tracker = newTracker();
  assert.equal(await look(path), "MS charts.purple");
});

test("the status is not known in an environment that was never downloaded here, and there is none outside an environment or for an unselected process", async () => {
  assert.equal(await look(write(util("copied"), "return 1;")), "? disabledForeground");
  assert.equal(await look(write(commerce("beta", "other"), "return 1;")), "none");
  assert.equal(await look(write(join(root, "loose.bml"), "return 1;")), "none");
});

test("the overwrite warning counts changed scripts that are not saved to CPQ, and leaves out new and saved ones", async () => {
  await download(util("same"), "return 1;");
  await download(util("changed"), "return 1;");
  await download(util("saved"), "return 1;");
  write(util("changed"), "return 22;");
  write(util("saved"), "return 22;");
  await send("save", util("saved"), "return 22;");
  await send("validate", write(util("fresh"), "return 1;"), "return 1;");
  assert.equal(await tracker.countUnsavedChanges(env), 1);
});

test("the Explorer shows the status in words with a coloured icon, and counts what is not deployed", async () => {
  await download(util("same"), "return 1;");
  await download(util("changed"), "return 1;");
  write(util("changed"), "return 22;");
  await send("save", util("changed"), "return 22;");
  await download(commerce("alpha", "one"), "return 1;");
  const tree = new BmlTreeDataProvider(service, output, resources, tracker);
  type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;
  const child = (label: string, node?: Node): Node => {
    const found = tree.getChildren(node).find((n) => n.label === label);
    assert.ok(found, `${label} is missing`);
    return found;
  };
  const bml = child("BML", child("DEV", child("Acme")));
  const utilGroup = child("Util Libraries", bml);
  assert.equal((await tree.getTreeItem(utilGroup)).description, "1 not deployed");
  assert.equal((await tree.getTreeItem(child("alpha", child("Commerce", bml)))).description, undefined);
  const changed = await tree.getTreeItem(child("changed", utilGroup));
  assert.equal(changed.description, "Saved to CPQ, not deployed");
  assert.equal((changed.iconPath as unknown as { color: ThemeColor }).color.id, "charts.purple");
  assert.match(String(changed.tooltip), /^Modified script: Saved to CPQ, not deployed\n/);
  assert.equal((await tree.getTreeItem(child("same", utilGroup))).description, "Same as CPQ");
});
