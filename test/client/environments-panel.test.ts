// Drives the real Manage Customer Environments panel with a stand-in for the VS Code API and a fake CPQ server:
// save the connection -> pick processes -> apply -> save -> run steps in order -> change a setting -> steps start again.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAMES = ["window", "workspace", "commands", "ViewColumn", "ConfigurationTarget", "ProgressLocation", "Uri", "languages", "EventEmitter", "ThemeIcon", "RelativePattern"];
registerHooks({
  resolve: (specifier, context, next) => (specifier === "vscode" ? { url: "stub:vscode", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === "stub:vscode" ? { format: "module", shortCircuit: true, source: NAMES.map((n) => `export const ${n} = globalThis.vscodeStub.${n};`).join("\n") } : next(url, context),
});

const root = mkdtempSync(join(tmpdir(), "bml-panel-"));
const settings: Record<string, unknown> = {};
const errors: string[] = [];
const questions: string[] = [];
let agrees = true;
const commandsRun: string[] = [];
let runCommand: (command: string) => Promise<boolean> = async () => true;
let send: (message: object) => Promise<void>;
const webview = { html: "", cspSource: "c", postMessage: async () => true, onDidReceiveMessage: (listener: typeof send) => void (send = listener) };

(globalThis as Record<string, unknown>).vscodeStub = {
  window: {
    createWebviewPanel: () => ({ webview, onDidDispose: () => undefined }),
    withProgress: (_options: unknown, run: (progress: unknown, token: unknown) => unknown) => run({}, { onCancellationRequested: () => undefined }),
    showErrorMessage: async (text: string) => void errors.push(text),
    showInformationMessage: async () => undefined,
    showWarningMessage: async (text: string, _options: unknown, action: string) => {
      questions.push(text);
      return agrees ? action : undefined;
    },
  },
  workspace: {
    fs: { readFile: (uri: { fsPath: string }) => readFile(uri.fsPath) },
    workspaceFolders: [{ uri: { fsPath: root } }],
    getConfiguration: () => ({ get: (key: string, fallback?: unknown) => settings[key] ?? fallback, update: async (key: string, value: unknown) => void (settings[key] = JSON.parse(JSON.stringify(value))) }),
  },
  commands: {
    executeCommand: async (command: string) => {
      commandsRun.push(command);
      return runCommand(command);
    },
  },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  EventEmitter: class {
    event = () => ({ dispose: () => undefined });
    fire = () => undefined;
    dispose = () => undefined;
  },
  ViewColumn: { Active: 1 },
  ConfigurationTarget: { Global: 1 },
  ProgressLocation: { Notification: 1 },
};

const { manageEnvironments } = await import("../../src/client/commands/environments.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  errors.length = 0;
  questions.length = 0;
  agrees = true;
});
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

function serve(failing = false): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (failing) return new Response("{}", { status: 403 });
    if (url.endsWith("/migrationResources")) {
      return Response.json({ items: [{ category: "COMMERCE", children: [{ name: "Oracle Quote", variableName: "oraclecpqo" }, { name: "Clone", variableName: "clone" }] }] });
    }
    const main = url.includes("/clone/") ? "quote" : "transaction";
    return Response.json({ items: [{ variableName: main, type: { lookupCode: "0" } }, { variableName: `${main}Line`, type: { lookupCode: "1" } }] });
  }) as typeof fetch;
}

const markup = (): string => webview.html.split("<script")[0];
/** Without the optional steps, which are always there. */
const steps = (): number => [...markup().matchAll(/>Step \d: [^<]*<\/strong>/g)].length;
const processesSaved = (): { processVarName: string; transactionVarName: string }[] => (settings.customers as { environments: { commerceProcesses?: [] }[] }[])[0].environments[0].commerceProcesses ?? [];
const CONNECTION = { name: "DEV", tag: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u" };
const ROW = { processVarName: "oraclecpqo", label: "Oracle Quote", transactionVarName: "transaction", transactionLineVarName: "transactionLine", isDefault: true };
const about = { customer: "Acme", name: "DEV" };

/** The files a download leaves behind. */
function downloaded(): void {
  mkdirSync(join(root, "Acme", "DEV", "developerTools"), { recursive: true });
  writeFileSync(join(root, "Acme", "DEV", ".bmlenv.json"), "{}");
}

/** An environment that is only in the settings: set up before 0.1.91, never saved on this page. */
async function openOldEnvironment(): Promise<void> {
  serve();
  rmSync(join(root, "Acme"), { recursive: true, force: true });
  const service = await openPanel();
  await service.setPassword("Acme", "DEV", "secret");
  await send({ type: "addCustomer", name: "Acme" });
  settings.customers = [{ name: "Acme", environments: [CONNECTION] }];
  await send({ type: "cancelEdit" });
}


async function openPanel(): Promise<InstanceType<typeof EnvironmentService>> {
  const secrets = new Map<string, string>();
  const state = new Map<string, unknown>();
  const secretStorage = { get: async (k: string) => secrets.get(k), store: async (k: string, v: string) => void secrets.set(k, v), delete: async (k: string) => void secrets.delete(k) };
  const memento = { get: (k: string) => state.get(k), update: async (k: string, v: unknown) => void state.set(k, v === undefined ? undefined : JSON.parse(JSON.stringify(v))) };
  const output = { appendLine: () => undefined };
  for (const key of Object.keys(settings)) delete settings[key];
  const service = new EnvironmentService(secretStorage as never, output as never);
  await manageEnvironments({ globalState: memento, subscriptions: [] } as never, service, output as never);
  return service;
}

test("from a new customer to the setup steps, and back to the first step after a change", async () => {
  serve();
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  assert.match(markup(), /New environment/);

  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.match(markup(), /value="oraclecpqo" checked/);
  assert.match(markup(), /value="clone">/);
  assert.equal(steps(), 0, "no steps before the processes are saved");
  assert.ok(!webview.html.includes("secret\""), "the password is not on the page");

  await send({ type: "applyProcesses", ...about, selected: ["oraclecpqo", "clone"], processes: [] });
  assert.match(markup(), /data-proc="transactionVarName" value="quote">/);
  assert.equal(steps(), 0, "no steps while the rows are not saved");
  assert.deepEqual(processesSaved(), [], "Apply saves nothing");

  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  assert.deepEqual(processesSaved().map((p) => p.processVarName), ["oraclecpqo"]);
  assert.match(markup(), /<tr data-saved-process>.*<code>transaction<\/code>/);
  assert.equal(steps(), 1);

  runCommand = async () => {
    downloaded();
    return true;
  };
  await send({ type: "downloadEnvironment", ...about });
  assert.equal(commandsRun.at(-1), "argano.bml.downloadEnvironment");
  assert.equal(steps(), 2);

  await send({ type: "editProcesses", ...about });
  assert.equal(steps(), 0);
  await send({ type: "cancelEdit", ...about });
  assert.equal(steps(), 2, "cancelling changes nothing");
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  assert.equal(steps(), 2, "saving without a change keeps the steps");
  await send({ type: "saveEnvironment", customer: "Acme", name: "DEV", environment: CONNECTION, password: "new-secret" });
  assert.equal(steps(), 2, "a new password alone keeps the steps");
  await send({ type: "saveProcesses", ...about, processes: [{ ...ROW, transactionVarName: "quote" }] });
  assert.equal(steps(), 1, "a change starts the steps again");
  assert.match(markup(), /<li class="now">/);

  await send({ type: "saveEnvironment", customer: "Acme", name: "DEV", environment: { ...CONNECTION, url: "https://dev2.example.com" }, password: "" });
  assert.deepEqual(processesSaved().map((p) => p.transactionVarName), ["quote"], "saving the connection keeps the processes");
  assert.deepEqual(errors, []);
});

test("the page opens on the environment that was right-clicked, not on the last one used", async () => {
  await openPanel();
  settings.customers = [{ name: "Acme", environments: [CONNECTION, { ...CONNECTION, name: "TEST", tag: "TEST" }] }];
  const context = { globalState: { get: () => undefined, update: async () => undefined }, subscriptions: [] };
  const service = new EnvironmentService({ get: async () => undefined } as never, { appendLine: () => undefined } as never);
  await manageEnvironments(context as never, service, {} as never);
  assert.match(markup(), /<h1>Acme \/ DEV<\/h1>/);
  await manageEnvironments(context as never, service, {} as never, { customerName: "Acme", environmentName: "TEST" });
  assert.match(markup(), /<h1>Acme \/ TEST<\/h1>/);
});

test("invalid input leaves the page as it is, so nothing typed is lost", async () => {
  serve();
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  const before = webview.html;
  await send({ type: "saveEnvironment", customer: "Acme", environment: { ...CONNECTION, url: "http://x.example.com" }, password: "secret" });
  assert.equal(webview.html, before);
  assert.match(errors[0], /https/);
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  const saved = webview.html;
  await send({ type: "saveProcesses", ...about, processes: [{ ...ROW, transactionVarName: "" }] });
  await send({ type: "saveProcesses", ...about, processes: [] });
  assert.equal(webview.html, saved);
  assert.match(errors[1], /main document/);
  assert.match(errors[2], /at least one/);
});

test("when CPQ refuses the list the connection stays saved and a process can be typed", async () => {
  serve(true);
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.match(markup(), /HTTP 403/);
  await send({ type: "addProcess", ...about, selected: ["mine"], processes: [] });
  assert.match(markup(), /data-proc="processVarName" value="mine"/);
  assert.match(markup(), /did not return the document names of mine/);
});

async function savedEnvironment(): Promise<void> {
  serve();
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
}

/** Starts Download and returns a function that lets it finish successfully. */
function startDownload(): () => Promise<void> {
  let finish: (ok: boolean) => void = () => undefined;
  runCommand = () => new Promise((resolve) => (finish = resolve));
  const running = send({ type: "downloadEnvironment", ...about });
  return () => {
    finish(true);
    return running;
  };
}

test("a folder left on disk does not count as saved processes", async () => {
  downloaded();
  await savedEnvironment();
  assert.equal(steps(), 0);
  assert.doesNotMatch(markup(), /data-process-row|data-saved-process/);
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  await send({ type: "deleteEnvironment", ...about });
  await send({ type: "startAdd" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.equal(steps(), 0, "also after deleting and adding it again");
});

test("a step that ends while a setting is being edited does not redraw the page", async () => {
  await savedEnvironment();
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  const finish = startDownload();
  await send({ type: "editProcesses", ...about });
  const editing = webview.html;
  await finish();
  assert.equal(webview.html, editing);
});

test("a step counts after a save that changed nothing, but not after a change", async () => {
  await savedEnvironment();
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  let finish = startDownload();
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  await finish();
  assert.equal(steps(), 2);
  await new Promise((resolve) => setTimeout(resolve, 5));
  finish = startDownload();
  await send({ type: "saveProcesses", ...about, processes: [{ ...ROW, label: "Other" }] });
  await finish();
  assert.equal(steps(), 1);
});

test("ticks that are not applied survive loading the list again, but not Cancel", async () => {
  await savedEnvironment();
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  await send({ type: "editProcesses", ...about });
  await send({ type: "tickProcesses", selected: ["oraclecpqo", "clone"] });
  await send({ type: "refreshProcesses", ...about, processes: [ROW] });
  assert.match(markup(), /value="clone" checked/);
  await send({ type: "cancelEdit", ...about });
  await send({ type: "editProcesses", ...about });
  assert.doesNotMatch(markup(), /value="clone" checked/, "cancelling drops them");
});

test("while rows are edited, nothing that would drop them can be used", async () => {
  await savedEnvironment();
  await send({ type: "applyProcesses", ...about, selected: ["oraclecpqo"], processes: [] });
  for (const control of ['data-change="selectEnvironment"', 'data-action="startAdd"', 'data-action="addCustomer"', 'data-action="editConnection"']) {
    assert.match(markup(), new RegExp(`${control} disabled`), control);
  }
  const editing = webview.html;
  await send({ type: "refreshProcesses", ...about, processes: [{ ...ROW, transactionVarName: "" }] });
  assert.equal(webview.html, editing, "an invalid row is reported and kept");
  assert.equal(errors.length, 1);
});

test("an empty workspace folder is not a download", async () => {
  await openOldEnvironment();
  mkdirSync(join(root, "Acme", "DEV"), { recursive: true });
  writeFileSync(join(root, "Acme", "DEV", ".bmlenv.json"), "{}");
  await send({ type: "selectEnvironment", ...about });
  assert.match(markup(), /Commerce processes<\/h2>/);
  assert.doesNotMatch(markup(), /data-process-row|data-saved-process/);
  assert.equal(steps(), 0);
});

test("a damaged attributes file does not count as fetched", async () => {
  await openOldEnvironment();
  downloaded();
  const metadata = join(root, "Acme", "DEV", "metadata");
  mkdirSync(join(metadata, "oraclecpqo"), { recursive: true });
  writeFileSync(join(metadata, "system-attributes.json"), JSON.stringify({ systemAttributes: [{ variableName: "_flag", label: "", description: "", type: null }] }));
  const page = async (text: string): Promise<string> => {
    writeFileSync(join(metadata, "oraclecpqo", "attributes.json"), text);
    await send({ type: "selectEnvironment", ...about });
    return markup().replace(/nonce-\w+/, "");
  };
  const damaged = await page("<<<<<<< HEAD");
  const usable = await page(JSON.stringify({ processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [], transactionLine: [] }));
  const missing = await page("");
  assert.equal(damaged, missing);
  assert.notEqual(damaged, usable);
});

test("an environment downloaded earlier keeps its process when the connection changes", async () => {
  await openOldEnvironment();
  downloaded();
  await send({ type: "selectEnvironment", ...about });
  assert.match(markup(), /data-saved-process/);
  await send({ type: "editConnection", ...about });
  await send({ type: "saveEnvironment", customer: "Acme", environment: { ...CONNECTION, username: "other" }, password: "secret" });
  assert.deepEqual(processesSaved().map((p) => p.processVarName), ["oraclecpqo"]);
  assert.equal(steps(), 1);
});

test("a page drawn while a request runs is blocked until it ends", async () => {
  await savedEnvironment();
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  const finish = startDownload();
  const answer = globalThis.fetch;
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: string) => {
    await wait;
    return answer(input);
  }) as typeof fetch;
  const applying = send({ type: "applyProcesses", ...about, selected: ["oraclecpqo", "clone"], processes: [ROW] });
  await finish();
  assert.match(markup(), /<body inert>/);
  release();
  await applying;
  assert.match(markup(), /<body>/);
  assert.match(markup(), /value="quote"/);
});

test("ticks and the load error stay after editing the connection is cancelled, before processes are saved", async () => {
  await savedEnvironment();
  await send({ type: "tickProcesses", selected: ["oraclecpqo", "clone"] });
  await send({ type: "editConnection", ...about });
  await send({ type: "cancelEdit" });
  assert.match(markup(), /value="clone" checked/);
  serve(true);
  await send({ type: "refreshProcesses", ...about, processes: [] });
  await send({ type: "editConnection", ...about });
  await send({ type: "cancelEdit" });
  await send({ type: "selectEnvironment", ...about });
  assert.match(markup(), /Could not load the commerce processes/);
  assert.match(markup(), /data-action="addProcess"/);
});

/** A site where only these REST versions answer; every other one gives `other`. */
function serveVersions(versions: number[], other = 404): number[] {
  serve();
  const answer = globalThis.fetch;
  const tried: number[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const version = Number(/\/rest\/v(\d+)\//.exec(String(input))?.[1]);
    tried.push(version);
    return versions.includes(version) ? answer(input) : new Response("", { status: other });
  }) as typeof fetch;
  return tried;
}
const savedVersion = (): unknown => (settings.customers as { environments: { restVersion?: number }[] }[])[0].environments[0].restVersion;
const shownVersion = (): string => /REST version<\/\w+>\s*<\w+[^>]*>(.*?)<\/(?:td|dd|div)>/s.exec(markup())?.[1] ?? markup().slice(0, 0);

test("the REST version that works is saved, shown and used for the next requests", async () => {
  serveVersions([18]);
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.equal(savedVersion(), 18);
  assert.equal(shownVersion(), "v18");

  const tried = serveVersions([18]);
  await send({ type: "applyProcesses", ...about, selected: ["oraclecpqo"], processes: [] });
  assert.deepEqual([...new Set(tried)], [18], "other requests use the saved version");
  await send({ type: "saveProcesses", ...about, processes: [ROW] });
  assert.equal(savedVersion(), 18, "saving the processes keeps it");

  serveVersions([], 503);
  await send({ type: "saveEnvironment", customer: "Acme", name: "DEV", environment: { ...CONNECTION, username: "other" }, password: "" });
  assert.equal(savedVersion(), 18, "a site that is down keeps the version found earlier");
  assert.match(shownVersion(), /^v18, .*not confirmed/);

  serveVersions([18, 19]);
  await send({ type: "refreshProcesses", ...about });
  assert.equal(savedVersion(), undefined, "v19 is the default, so it is not written down");
  assert.equal(shownVersion(), "v19");
});

test("a version that returns an empty list of processes is confirmed; only the list is missing", async () => {
  globalThis.fetch = (async (input: string | URL | Request) => (String(input).includes("/rest/v18/") ? Response.json({ items: [] }) : new Response("", { status: 404 }))) as typeof fetch;
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.equal(savedVersion(), 18);
  assert.equal(shownVersion(), "v18");
  assert.match(markup(), /returned no commerce processes/);
});

test("another site does not take over the version, and an environment is saved without a confirmed one", async () => {
  serveVersions([17]);
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: CONNECTION, password: "secret" });
  assert.equal(savedVersion(), 17);
  const tried = serveVersions([], 401);
  await send({ type: "saveEnvironment", customer: "Acme", name: "DEV", environment: { ...CONNECTION, url: "https://new.example.com" }, password: "" });
  assert.deepEqual(tried, [19], "a refused login is tried once");
  assert.equal(savedVersion(), undefined);
  assert.match(shownVersion(), /^v19, .*not confirmed/);
  assert.match(markup(), /The login failed \(HTTP 401\)/);
  assert.match(markup(), /https:\/\/new\.example\.com/);
});

const inSettings = (): { name: string; tag?: string; type: string }[] => (settings.customers as { environments: { name: string; tag?: string; type: string }[] }[])[0].environments;
const optionOf = (tag: string): string => new RegExp(`<option value="${tag}"[^>]*>[^<]*`).exec(markup())?.[0] ?? "";

test("a new environment needs a free tag; its type follows from the tag and an empty name becomes the tag", async () => {
  serve();
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await send({ type: "saveEnvironment", customer: "Acme", environment: { ...CONNECTION, tag: "" }, password: "secret" });
  assert.match(errors.pop() ?? "", /^Choose which environment/);
  await send({ type: "saveEnvironment", customer: "Acme", environment: { ...CONNECTION, name: " ", tag: "PRODFIX", type: "non-prod" }, password: "secret" });
  assert.deepEqual(inSettings().map(({ name, tag, type }) => [name, tag, type]), [["PRODFIX", "PRODFIX", "prod"]]);
  await send({ type: "startAdd" });
  assert.match(optionOf("PRODFIX"), / disabled>PRODFIX - used by PRODFIX$/);
  assert.doesNotMatch(optionOf("DEV"), /disabled/);
  await send({ type: "saveEnvironment", customer: "Acme", environment: { ...CONNECTION, name: "Other", tag: "PRODFIX" }, password: "secret" });
  assert.match(errors.pop() ?? "", /already has a PRODFIX environment/);
  assert.equal(inSettings().length, 1);
});

test("an older environment asks for its tag on Edit, and keeps its name, processes and steps", async () => {
  serve();
  const service = await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  const { tag: _, ...older } = CONNECTION;
  settings.customers = [{ name: "Acme", environments: [{ ...older, name: "DEV-FIX", commerceProcesses: [ROW] }, { ...older, name: "Test" }] }];
  await service.setPassword("Acme", "DEV-FIX", "secret");
  const at = { customer: "Acme", name: "DEV-FIX" };
  await send({ type: "selectEnvironment", ...at });
  assert.match(markup(), /Not chosen\. Select Edit/);
  await send({ type: "editConnection", ...at });
  assert.match(markup(), /Choose which environment <strong>DEV-FIX<\/strong> is/);
  assert.match(markup(), /<option value="" selected disabled>/);
  assert.match(optionOf("TEST"), /used by TEST$/);
  await send({ type: "saveEnvironment", ...at, environment: { ...older, name: "DEV-FIX", tag: "" }, password: "" });
  assert.match(errors.pop() ?? "", /^Choose which environment/);
  await send({ type: "saveEnvironment", ...at, environment: { ...older, name: "DEV-FIX", tag: "DEV" }, password: "" });
  assert.deepEqual(inSettings().map(({ name, tag }) => [name, tag]), [["DEV-FIX", "DEV"], ["Test", undefined]]);
  assert.match(markup(), /<h1>Acme \/ DEV-FIX \(DEV\)<\/h1>/);
  assert.equal(processesSaved()[0].processVarName, "oraclecpqo");
  assert.equal(await service.getPassword("Acme", "DEV-FIX"), "secret");
  assert.deepEqual(service.placeNow({ customer: "Acme", environment: "DEV-FIX", title: "DEV-FIX", type: "prod" }), { customer: "Acme", environment: "DEV-FIX", title: "DEV-FIX (DEV)", type: "non-prod" }, "an open page follows the settings");
  assert.equal(service.labelOf("Acme", "Gone"), "Acme / Gone");
  await send({ type: "selectEnvironment", customer: "Acme", name: "Test" });
  await send({ type: "editConnection", customer: "Acme", name: "Test" });
  assert.match(optionOf("TEST"), / selected>TEST$/, "a name on the list needs no choice");
});

test("an environment whose tag changes its type says so before it is saved", async () => {
  serve();
  await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  settings.customers = [{ name: "Acme", environments: [{ ...CONNECTION, name: "PROD", tag: undefined }, CONNECTION] }];
  for (const [name, isShown] of [["PROD", true], ["DEV", false]] as const) {
    await send({ type: "selectEnvironment", customer: "Acme", name });
    await send({ type: "editConnection", customer: "Acme", name });
    const warning = /<div data-type-warning="prod"([^>]*)>.*?Save and Deploy are then blocked/.exec(markup());
    assert.equal(warning?.[1] === "", isShown, name);
    await send({ type: "cancelEdit", customer: "Acme", name });
  }
  assert.equal(inSettings()[0].type, "non-prod", "nothing changes without a save");
});

test("a step says when an older version saved its attributes without IDs", async () => {
  serve();
  const service = await openPanel();
  await send({ type: "addCustomer", name: "Acme" });
  await service.setPassword("Acme", "DEV", "secret");
  downloaded();
  const metadata = join(root, "Acme", "DEV", "metadata");
  mkdirSync(join(metadata, "oraclecpqo"), { recursive: true });
  const file = { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [], transactionLine: [] };
  const configuration = { fetchedAt: "", environment: "DEV", families: [], isAllProductsKnown: false, products: [] };
  const count = async (hasIds: object): Promise<number> => {
    writeFileSync(join(metadata, "oraclecpqo", "attributes.json"), JSON.stringify({ ...file, ...hasIds }));
    writeFileSync(join(metadata, "configuration-attributes.json"), JSON.stringify({ ...configuration, ...hasIds }));
    writeFileSync(join(metadata, "system-attributes.json"), JSON.stringify({ systemAttributes: [{ variableName: "_system_date", label: "Date", type: "Date" }] }));
    settings.customers = [{ name: "Acme", environments: [{ ...CONNECTION, commerceProcesses: [ROW] }] }];
    await send({ type: "cancelEdit" });
    return markup().split("The IDs of the attributes are not saved yet").length - 1;
  };
  assert.equal(await count({}), 2, "commerce and configuration");
  assert.equal(await count({ hasIds: true }), 0);
});

test("Read-only is saved without a question, and is left only after one", async () => {
  await openOldEnvironment();
  const mode = (): string | undefined => (settings.customers as { environments: { mode?: string }[] }[])[0].environments[0].mode;
  const saveAs = (environment: object) => send({ type: "saveEnvironment", ...about, environment: { ...CONNECTION, ...environment }, password: "" });
  await saveAs({ mode: "read-only" });
  assert.equal(mode(), "read-only");
  assert.deepEqual(questions, []);
  assert.match(markup(), /Test environment, Read-only/);

  agrees = false;
  await saveAs({ mode: "read-write" });
  assert.equal(mode(), "read-only", "Cancel saves nothing");
  assert.match(questions[0], /^Allow changes on Acme \/ DEV\?$/);
  await saveAs({});
  assert.equal(mode(), "read-only", "a page that sends no mode changes none");
  await saveAs({ mode: "anything" });
  assert.equal(mode(), "read-only", "an unknown mode never opens a site");

  agrees = true;
  await saveAs({ mode: "read-write" });
  assert.equal(mode(), undefined);
});

test("only a new environment takes its mode from the tag", async () => {
  await openOldEnvironment();
  await send({ type: "editConnection", ...about });
  assert.match(markup(), /data-field="mode"/);
  assert.doesNotMatch(markup(), /data-follows-type/);
  await send({ type: "cancelEdit" });
  await send({ type: "startAdd" });
  assert.match(markup(), /data-follows-type/);
});
