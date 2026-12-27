// Drives the Script status through the tracker and the Explorer tree on real files, with a stand-in for the VS Code API.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePath } from "../../src/shared/pathing.ts";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";

const messages: string[] = [];
const opened: string[] = [];
const NAMES = ["env", "window", "workspace", "commands", "languages", "Uri", "EventEmitter", "TreeItem", "TreeItemCollapsibleState", "ThemeIcon", "ThemeColor", "FileDecoration", "CodeLens", "Range", "StatusBarAlignment", "ConfigurationTarget"];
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
  window: { showInformationMessage: (text: string) => void messages.push(text), showWarningMessage: (text: string) => void messages.push(text) },
  env: { openExternal: async (target: string) => void opened.push(target) },
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    getWorkspaceFolder: () => ({ uri: uri(root) }),
    get textDocuments() {
      return openDocuments;
    },
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => (settings as Record<string, unknown>)[key] ?? fallback }),
  },
  commands: {},
  languages: { getDiagnostics: () => [] },
  Uri: { file: uri, parse: (text: string) => text },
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
const { openOnServerCommand, serverLinkOf } = await import("../../src/client/server-link.ts");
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

/** One download of the whole environment. */
const downloadAll = (files: Record<string, string>): Promise<void> =>
  tracker.recordDownloadedBatch(env, Object.entries(files).map(([path, text]) => ({ bmlPath: write(path, text), bmlText: text, metaText: null })), "DEV");
const download = (path: string, text: string): Promise<void> => downloadAll({ [path]: text });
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

test("Open on CPQ Server opens the page of a script that CPQ has, and otherwise says why not", async () => {
  const deps = { service, tracker };
  const old = commerce("alpha", "tax_c");
  await download(old, "return 1;");
  await openOnServerCommand(deps, uri(old) as never);
  assert.match(opened.pop() ?? "", /^https:\/\/dev\.example\.com\/cpq\/redwood\/vp\/.*\?document=transaction&mode=edit&name=tax_c&process=alpha&type=commerce$/);
  await openOnServerCommand(deps, { path: old });
  assert.equal(opened.splice(0).length, 1, "a row of the Argano CPQ Explorer");
  const fresh = write(util("fresh"), 'return "";');
  await openOnServerCommand(deps, uri(fresh) as never);
  assert.match(messages.pop() ?? "", /Not on CPQ yet/);
  await send("save", fresh, 'return "";');
  await openOnServerCommand(deps, uri(fresh) as never);
  assert.match(opened.pop() ?? "", /\?mode=edit&name=fresh$/);
  await openOnServerCommand(deps, uri(commerce("beta", "other_c")) as never);
  await openOnServerCommand(deps, uri(join(root, "loose.bml")) as never);
  assert.equal(opened.length, 0);
  assert.match(messages.pop() ?? "", /library script/);
  assert.match(messages.pop() ?? "", /not selected/);
  const loose = join(root, "Acme", "DEV", "loose", "loose.bml");
  assert.equal(serverLinkOf({ kind: "util", process: null, varName: "loose", codePath: loose } as never, deps), null, "no note about a download that cannot help");
});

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
  await send("save", write(path, "return 22;"), "return 22;");
  tracker = newTracker();
  assert.equal(await look(path), "MS charts.purple");
});

test("the status is not known in an environment that was never downloaded here, and there is none outside an environment or for an unselected process", async () => {
  assert.equal(await look(write(util("copied"), "return 1;")), "? disabledForeground");
  assert.equal(await look(write(commerce("beta", "other"), "return 1;")), "none");
  assert.equal(await look(write(join(root, "loose.bml"), "return 1;")), "none");
});

test("a script that CPQ no longer has is not green after the next download, and a new saved one keeps its status", async () => {
  await downloadAll({ [util("removed")]: "return 1;", [util("stays")]: "return 1;" });
  await send("save", write(util("fresh"), "return 1;"), "return 1;");
  await downloadAll({ [util("stays")]: "return 1;" });
  assert.equal(await look(util("removed")), "N charts.orange");
  assert.equal(await look(util("stays")), "✓ charts.green");
  assert.equal(await look(util("fresh")), "NS charts.purple");
});

test("a script is new after downloading an environment without scripts, also after a restart", async () => {
  await downloadAll({});
  tracker = newTracker();
  assert.equal(await look(write(util("fresh"), "return 1;")), "N charts.orange");
});

test("an environment downloaded with 0.1.95 is still known after its scripts were deployed and VS Code restarted", async () => {
  const path = write(util("old"), "return 1;");
  stored = { "argano.bml.validationRecords": { [normalizePath(path)]: { hash: "x", verifiedAt: "2026-12-01T00:00:00.000Z", envName: "DEV", source: "downloaded", lastResult: "passed" } } };
  tracker = newTracker();
  await send("deploy", path, "return 1;");
  tracker = newTracker();
  assert.equal(await look(write(util("fresh"), "return 1;")), "N charts.orange");
});

test("a downloaded script without metadata in the download is green beside a local metadata file", async () => {
  write(util("old").replace(".bml", "-meta.json"), "{}");
  await download(util("old"), "return 1;");
  assert.equal(await look(util("old")), "✓ charts.green");
});

test("the overwrite warning counts changed scripts that are not saved to CPQ, and leaves out new and saved ones", async () => {
  await downloadAll({ [util("same")]: "return 1;", [util("changed")]: "return 1;", [util("saved")]: "return 1;", [util("invalid")]: "return 1;", [commerce("beta", "other")]: "return 1;" });
  write(util("changed"), "return 22;");
  write(commerce("beta", "other"), "return 22;");
  await send("validate", util("invalid"), "return 1;", "line 1: bad");
  write(util("saved"), "return 22;");
  await send("save", util("saved"), "return 22;");
  await send("deploy", util("saved"), "return 22;", "1 unit test failed");
  await send("validate", write(util("fresh"), "return 1;"), "return 1;");
  assert.equal(await tracker.countUnsavedChanges(env), 1);
  assert.equal(await tracker.countUndeployed([util("same"), util("changed"), commerce("beta", "other")]), 2, "a process that is not selected counts too");
});

test("the Explorer shows the status in words with a coloured icon, and counts what is not deployed", async () => {
  await downloadAll({ [util("same")]: "return 1;", [util("changed")]: "return 1;", [commerce("alpha", "one")]: "return 1;" });
  write(util("changed"), "return 22;");
  await send("save", util("changed"), "return 22;");
  const tree = new BmlTreeDataProvider(service, output, resources, tracker, noTasks, noSearches);
  type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;
  const child = (label: string, node?: Node): Node => {
    const found = tree.getChildren(node).find((n) => n.label === label || n.variableName === label);
    assert.ok(found, `${label} is missing`);
    return found;
  };
  const bml = child("BML", child("DEV", child("Acme")));
  const utilGroup = child("Util Libraries", bml);
  assert.equal((await tree.getTreeItem(utilGroup)).description, "2 scripts · 2 lines · 1 not deployed");
  assert.equal((await tree.getTreeItem(child("alpha", child("Commerce", bml)))).description, "1 script · 1 line");
  const changed = await tree.getTreeItem(child("changed", utilGroup));
  assert.equal(changed.description, "Saved to CPQ, not deployed");
  assert.equal((changed.iconPath as unknown as { color: ThemeColor }).color.id, "charts.purple");
  assert.match(String(changed.tooltip), /^Modified script: Saved to CPQ, not deployed\n/);
  assert.equal((await tree.getTreeItem(child("same", utilGroup))).description, "Same as CPQ");
});
