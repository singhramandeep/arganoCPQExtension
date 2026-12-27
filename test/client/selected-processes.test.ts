// Drives the real download, Explorer tree, Analyze Code and AI tools with a stand-in for the VS Code API:
// an environment with two selected processes (alpha, gamma) and one that is not selected (beta).
import { fileURLToPath } from "node:url";
import { OPEN_FUNCTION_DOC_COMMAND } from "../../src/shared/features/hover-commands.ts";
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { serializeSystemAttributes } from "../../src/shared/system-attributes.ts";
import { createZip } from "../../src/shared/zip.ts";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";

const NAMES = ["window", "workspace", "commands", "languages", "ProgressLocation", "ConfigurationTarget", "Uri", "EventEmitter", "StatusBarAlignment", "lm", "TreeItem", "TreeItemCollapsibleState", "ThemeIcon", "ThemeColor", "FileDecoration", "CodeLens", "Range"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

const root = mkdtempSync(join(tmpdir(), "bml-selected-"));
const env = join(root, "Acme", "DEV");
const row = (processVarName: string) => ({ processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine" });
let settings: Record<string, unknown> = {};
let warnings: { text: string; detail: string }[] = [];
let answer: string | undefined;
let deletedWithTrash: string[] = [];
const uri = (fsPath: string) => ({ fsPath, scheme: "file" });

function filesBelow(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)]));
}

(globalThis as Record<string, unknown>).vscodeStub = {
  window: {
    withProgress: (_options: unknown, run: (progress: unknown, token: unknown) => unknown) => run({ report: () => undefined }, { onCancellationRequested: () => ({ dispose: () => undefined }), isCancellationRequested: false }),
    showErrorMessage: async (text: string) => void warnings.push({ text, detail: "" }),
    showInformationMessage: async () => undefined,
    showWarningMessage: async (text: string, options?: { detail?: string }) => {
      warnings.push({ text, detail: options?.detail ?? "" });
      return answer;
    },
  },
  workspace: {
    workspaceFolders: [{ uri: uri(root) }],
    textDocuments: [],
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => settings[key] ?? fallback, inspect: () => ({ globalValue: "never" }) }),
    findFiles: async () => filesBelow(root).filter((p) => /[\\/]metadata[\\/]/.test(p)).map(uri),
    openTextDocument: async (u: { fsPath: string }) => ({ uri: u, getText: () => readFileSync(u.fsPath, "utf8") }),
    fs: {
      createDirectory: async (u: { fsPath: string }) => void mkdirSync(u.fsPath, { recursive: true }),
      writeFile: async (u: { fsPath: string }, data: Uint8Array) => {
        mkdirSync(dirname(u.fsPath), { recursive: true });
        writeFileSync(u.fsPath, data);
      },
      readFile: async (u: { fsPath: string }) => readFileSync(u.fsPath),
      stat: async (u: { fsPath: string }) => statSync(u.fsPath),
      rename: async () => undefined,
      delete: async (u: { fsPath: string }, options: { useTrash?: boolean }) => {
        if (options.useTrash === true) deletedWithTrash.push(u.fsPath);
        rmSync(u.fsPath, { recursive: true });
      },
    },
  },
  commands: { executeCommand: async () => undefined },
  languages: { getDiagnostics: () => [] },
  Uri: { file: uri, joinPath: (u: { fsPath: string }, ...parts: string[]) => uri(join(u.fsPath, ...parts)) },
  EventEmitter: class {
    event = (): void => undefined;
    fire = (): void => undefined;
  },
  ProgressLocation: { Notification: 1 },
  ConfigurationTarget: { Global: 1 },
  StatusBarAlignment: { Left: 1 },
  lm: undefined,
  TreeItem: class {},
  TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
  ThemeIcon: class {},
};

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { downloadEnvironmentCode } = await import("../../src/client/commands/download.ts");
const { analyzeCodeCommand } = await import("../../src/client/commands/analyze-code.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { agentToolHandlers } = await import("../../src/client/ai-tools.ts");
const { pickProcess } = await import("../../src/client/commands/pick-process.ts");
const { classifyForEnvironment } = await import("../../src/client/commands/move-library.ts");
const { generateLibraryDirectory } = await import("../../src/client/library-directory.ts");
const { loadDataTableUsage } = await import("../../src/client/data-table-usage-store.ts");
const { buildMetadataView } = await import("../../src/client/metadata-form.ts");

const output = { appendLine: () => undefined, error: () => undefined, info: () => undefined } as never;
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const preselected = { customer: "Acme", environmentName: "DEV" };
const script = (process: string, name: string): string => `commerceAndDocuments/processDefinition/${process}/transaction/libraries/${name}/${name}.bml`;
const attribute = (variableName: string) => ({ variableName, label: "Shared price", description: "", type: "Text", usageType: null });

function write(relative: string, text: string): void {
  const path = join(env, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function writeMetadata(process: string): void {
  write(`metadata/${process}/attributes.json`, JSON.stringify({ ...row(process), transaction: [attribute("sharedPrice_t"), attribute(`${process}Price_t`)], transactionLine: [] }));
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  rmSync(env, { recursive: true, force: true });
  settings = { customers: [{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", commerceProcesses: [row("alpha"), row("gamma")] }] }] };
  warnings = [];
  deletedWithTrash = [];
  answer = undefined;
  const files: [string, string][] = [
    ["developerTools/bmlLibrary/helper/helper.bml", 'return "";'],
    [script("alpha", "one_c"), "return sharedPrice_t;"],
    [script("alpha", "two_c"), "return sharedPrice_t;"],
    [script("gamma", "three_c"), "return sharedPrice_t;"],
    [script("beta", "four_c"), "return sharedPrice_t;"],
  ];
  globalThis.fetch = (async () => new Response(createZip(files.map(([path, text]) => ({ path, data: new TextEncoder().encode(text) }))) as never)) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

const { applyDeps } = await import("../helpers/versions.ts");
const deps = applyDeps(service);

test("a first download leaves out the unselected process and asks nothing", async () => {
  assert.equal(await downloadEnvironmentCode(service, output, deps, preselected), true);
  assert.ok(existsSync(join(env, script("alpha", "one_c"))));
  assert.ok(!existsSync(join(env, "commerceAndDocuments", "processDefinition", "beta")));
  assert.deepEqual(warnings, []);
});

test("folders of an unselected process are deleted after a download only when the user agrees, and go to the Recycle Bin", async () => {
  write(script("beta", "old_c"), "return 1;");
  writeMetadata("beta");
  writeMetadata("alpha");
  write("bml-developer-docs/beta/old_c.md", "# old");
  write("bml-developer-docs/alpha/one_c.md", "# one");
  assert.equal(await downloadEnvironmentCode(service, output, deps, preselected), true);
  const warning = warnings.find((w) => w.text.startsWith("Delete the folders"));
  assert.match(warning?.detail ?? "", /processDefinition\/beta\nmetadata\/beta\nbml-developer-docs\/beta\n/);
  assert.doesNotMatch(warning?.detail ?? "", /alpha/);
  assert.ok(existsSync(join(env, script("beta", "old_c"))), "kept without the user's agreement");

  answer = "Delete Folders";
  assert.equal(await downloadEnvironmentCode(service, output, deps, preselected), true);
  assert.equal(deletedWithTrash.length, 3);
  assert.ok(!existsSync(join(env, "metadata", "beta")));
  assert.ok(existsSync(join(env, "metadata", "alpha", "attributes.json")));
});

test("an environment whose processes were never saved downloads and keeps all of them", async () => {
  settings = { customers: [{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u" }] }] };
  await downloadEnvironmentCode(service, output, deps, preselected);
  assert.ok(existsSync(join(env, script("beta", "four_c"))));
});

/** Everything on disk, also the unselected process, as after unticking it. */
async function fullEnvironment(): Promise<void> {
  await downloadEnvironmentCode(service, output, deps, preselected);
  write(script("beta", "four_c"), "return sharedPrice_t;");
  for (const process of ["alpha", "beta", "gamma"]) writeMetadata(process);
  write("metadata/system-attributes.json", serializeSystemAttributes([{ variableName: "_system_user_login", label: "", description: "", type: "Text" }] as never));
}

test("Analyze Code counts each process on its own and leaves out the unselected one", async () => {
  await fullEnvironment();
  assert.equal(await analyzeCodeCommand(service, output, preselected), true, JSON.stringify(warnings));
  const usedIn = (process: string): string | undefined => /`sharedPrice_t`.*\| (\d+) \|/.exec(readFileSync(join(env, "metadata", process, "common-variables.md"), "utf8"))?.[1];
  assert.deepEqual([usedIn("alpha"), usedIn("gamma")], ["2", "1"]);
  assert.ok(!existsSync(join(env, "metadata", "beta", "common-variables.md")));
  assert.doesNotMatch(readFileSync(join(env, "metadata", "library-directory.md"), "utf8"), /four_c/);
});

test("the Explorer shows BML > Commerce > process > libraries, and attributes under their process", async () => {
  await fullEnvironment();
  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null }, noTasks, noSearches);
  type Node = Parameters<typeof tree.getChildren>[0];
  const labels = (nodes: ReturnType<typeof tree.getChildren>): string[] => nodes.map((n) => n.label);
  const open = (...path: string[]): ReturnType<typeof tree.getChildren> => {
    let node: Node;
    for (const label of path) {
      node = tree.getChildren(node).find((n) => n.label === label);
      assert.ok(node, `${label} is missing`);
    }
    return tree.getChildren(node);
  };
  assert.deepEqual(labels(open("Acme", "DEV")), ["BML", "Data Tables", "Commerce Attributes", "Configuration Attributes", "Metadata Files", "Tasks"]);
  assert.deepEqual(labels(open("Acme", "DEV", "BML")), ["Util Libraries", "Commerce", "Global BML Workspace", "Inbuilt Functions"]);
  assert.equal(open("Acme", "DEV", "BML", "Inbuilt Functions").length, 16);
  const dateNodes = open("Acme", "DEV", "BML", "Inbuilt Functions", "Date");
  const adddays = await tree.getTreeItem(dateNodes.find((n) => n.label === "adddays") as never);
  assert.deepEqual([adddays.command?.command, adddays.command?.arguments], [OPEN_FUNCTION_DOC_COMMAND, [{ fn: "adddays" }]]);
  assert.deepEqual(labels(open("Acme", "DEV", "BML", "Commerce")), ["alpha", "gamma"]);
  assert.deepEqual(labels(open("Acme", "DEV", "BML", "Commerce", "alpha")), ["one_c.bml", "two_c.bml"]);
  assert.deepEqual(labels(open("Acme", "DEV", "Commerce Attributes")), ["System", "alpha", "gamma"]);
});

test("the AI attribute lookup answers from one process and never from an unselected one", async () => {
  await fullEnvironment();
  const find = agentToolHandlers({ service, output } as never).argano_bml_find_attribute;
  const inAlpha = JSON.parse(await find({ query: "price", filePath: join(env, script("alpha", "one_c")) }));
  assert.deepEqual(inAlpha.matches.map((m: { variableName: string }) => m.variableName).sort(), ["alphaPrice_t", "sharedPrice_t"]);
  assert.equal(JSON.parse(await find({ query: "price", filePath: env, process: "gamma" })).process, "gamma");
  assert.match(await find({ query: "price", filePath: join(env, "developerTools", "x.bml") }), /alpha, gamma\. Never combine them: ask the user/);
  assert.match(await find({ query: "price", filePath: join(env, script("beta", "four_c")) }), /not selected in Manage Customer Environments/);
  assert.match(await find({ query: "price", filePath: env, process: "beta" }), /no metadata for a selected process beta/);
});

test("the AI library lookup returns commerce libraries of the script's process only", async () => {
  await fullEnvironment();
  await analyzeCodeCommand(service, output, preselected);
  const find = agentToolHandlers({ service, output } as never).argano_bml_find_library;
  const names = async (query: string, process: string): Promise<string[]> => JSON.parse(await find({ query, filePath: join(env, script(process, "x_c")) })).matches.map((m: { process?: string }) => m.process);
  assert.deepEqual(await names("one_c", "alpha"), ["alpha"]);
  assert.deepEqual(await names("one_c", "gamma"), []);
});

test("a new Commerce library is not asked for its process when only one is selected", async () => {
  await fullEnvironment();
  const environment = { name: "DEV", type: "non-prod" as const, url: "https://dev.example.com", username: "u", commerceProcesses: [row("gamma")] };
  assert.equal(await pickProcess(env, environment), "gamma");
});

test("the AI library lookup never mixes processes: it asks, and refuses an unselected one", async () => {
  await fullEnvironment();
  await analyzeCodeCommand(service, output, preselected);
  const find = agentToolHandlers({ service, output } as never).argano_bml_find_library;
  assert.match(await find({ query: "one_c", filePath: env, kind: "commerce" }), /alpha, gamma\. Never combine them: ask the user/);
  const open = JSON.parse(await find({ query: "one_c helper", filePath: env }));
  assert.ok(open.matches.every((m: { process?: string }) => m.process === undefined));
  assert.match(open.commerceLibraries, /ask the user/);
  assert.match(await find({ query: "four_c", filePath: env, process: "beta" }), /no metadata for a selected process beta/);
});

test("a process the agent names wins over the active editor", async () => {
  await fullEnvironment();
  const window = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
  window.activeTextEditor = { document: { uri: uri(join(env, script("alpha", "one_c"))) } };
  try {
    const find = agentToolHandlers({ service, output } as never).argano_bml_find_attribute;
    assert.equal(JSON.parse(await find({ query: "price", process: "gamma" })).process, "gamma");
    assert.equal(JSON.parse(await find({ query: "price" })).process, "alpha");
  } finally {
    delete window.activeTextEditor;
  }
});

test("files made before the selection changed do not bring an unselected process back", async () => {
  await fullEnvironment();
  write("metadata/beta/attributes.json", JSON.stringify({ ...row("beta"), transaction: [attribute("_system_beta_only")], transactionLine: [] }));
  await analyzeCodeCommand(service, output, preselected);
  assert.doesNotMatch(readFileSync(join(env, "metadata", "system-attributes.md"), "utf8"), /_system_beta_only/);
  const query = (process: string) => ({ relativePath: script(process, "x_c"), label: "x_c", queries: [] });
  write("metadata/data-table-usage.json", JSON.stringify({ version: 1, analyzedAt: "2026-01-01T00:00:00.000Z", tables: { Mixed: { scripts: [query("alpha"), query("beta")] }, BetaOnly: { scripts: [query("beta")] } } }));
  const usage = loadDataTableUsage(env, output, service.selectedProcesses(join(env, "metadata", "dataTables.json")));
  assert.deepEqual(Object.entries(usage?.tables ?? {}).map(([name, t]) => [name, t.scripts.length]), [["Mixed", 1]]);
});

test("Move to CPQ Library compares the code with one process at a time and ignores unselected ones", async () => {
  await fullEnvironment();
  const selected = service.selectedProcesses(join(env, "metadata", "dataTables.json"));
  assert.deepEqual(classifyForEnvironment(env, "return alphaPrice_t + gammaPrice_t + sharedPrice_t;", output, selected).matchedAttributes.length, 2);
  assert.equal(classifyForEnvironment(env, "return betaPrice_t;", output, selected).kind, "util");
});

test("the Metadata panel shows only the message for a script of an unselected process", async () => {
  await fullEnvironment();
  const target = { codePath: join(env, script("beta", "four_c")), kind: "commerce" as const, process: "beta", varName: "four_c" };
  const view = await buildMetadataView(target, { cspSource: "" } as never, output, { service } as never);
  assert.match(view.html, /not selected in Manage Customer Environments/);
  assert.doesNotMatch(view.html, /betaPrice_t/);
});

test("the AI asks for the process also when only one selected process has metadata, and typed notes are kept", async () => {
  await fullEnvironment();
  rmSync(join(env, "metadata", "gamma"), { recursive: true });
  const find = agentToolHandlers({ service, output } as never).argano_bml_find_attribute;
  assert.match(await find({ query: "price", filePath: env }), /ask the user which one/);
  assert.match(await find({ query: "price", filePath: env, process: "gamma" }), /No attributes\.json for process gamma/);
  const notes = "# Library Directory\n\ntyped notes\n";
  write("metadata/library-directory.md", notes);
  for (const folder of ["commerceAndDocuments", "developerTools"]) rmSync(join(env, folder), { recursive: true });
  assert.equal(await generateLibraryDirectory(env, "Acme / DEV", output, service.selectedProcesses(join(env, "metadata", "dataTables.json"))), 0);
  assert.equal(readFileSync(join(env, "metadata", "library-directory.md"), "utf8"), notes);
});
