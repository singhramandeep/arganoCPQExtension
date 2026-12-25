// The real Show Skipped Checks command, with stand-ins for the VS Code API and the language server.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { env, output, reset, root, seen, write } from "../helpers/vscode-stub.ts";

const { registerSkippedChecks } = await import("../../src/client/commands/skipped-checks.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");

interface Panel {
  html: string;
  reveals: number;
  send: (message: unknown) => Promise<void>;
  close: () => void;
}
interface Stub {
  window: Record<string, unknown>;
  workspace: { workspaceFolders: unknown[]; onDidChangeConfiguration?: unknown };
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
const uri = (fsPath: string) => ({ fsPath, scheme: "file" });

let panels: Panel[] = [];
let picks: string[] = [];
let requests: { method: string; folder: string }[] = [];
let answer: () => Promise<unknown>;

const rowAt = (line: number) => ({ path: "developerTools/bmlLibrary/calc/calc.bml", line, text: "x = 1;", rule: "print-statement", isLeftOut: false, mark: null });
const activeScript = (path: string | undefined): void => void (stub.window.activeTextEditor = path === undefined ? undefined : { document: { uri: uri(path) } });
const show = (...args: unknown[]): Promise<void> => {
  const run = (globalThis as unknown as { vscodeStub: { commands: { executeCommand: (id: string, ...a: unknown[]) => Promise<void> } } }).vscodeStub.commands.executeCommand;
  return run("argano.bml.showSkippedChecks", ...args);
};

registerSkippedChecks({ subscriptions: [] } as never, {
  service: new EnvironmentService({} as never, output),
  output,
  server: {
    sendRequest: async (method: string, { folder }: { folder: string }) => {
      requests.push({ method, folder });
      return (await answer()) as never;
    },
  },
});

beforeEach(() => {
  reset();
  panels.forEach((p) => p.close());
  [panels, picks, requests] = [[], [], []];
  answer = async () => ({ ignoredWarnings: [rowAt(1)], unverifiedVariables: [], turnedOff: [] });
  activeScript(undefined);
  stub.workspace.workspaceFolders = [{ uri: uri(root) }];
  stub.workspace.onDidChangeConfiguration = () => ({ dispose: () => undefined });
  stub.window.showQuickPick = async (items: { label: string }[], options: { placeHolder: string }) => {
    picks.push(options.placeHolder);
    return items[0];
  };
  stub.window.createWebviewPanel = () => {
    let receive: Panel["send"] = async () => undefined;
    let dispose = (): void => undefined;
    const panel: Panel = { html: "", reveals: 0, send: (m) => receive(m), close: () => dispose() };
    panels.push(panel);
    return {
      webview: {
        cspSource: "c",
        set html(value: string) {
          panel.html = value;
        },
        onDidReceiveMessage: (listener: Panel["send"]) => void (receive = listener),
      },
      reveal: () => void panel.reveals++,
      onDidDispose: (listener: () => void) => void (dispose = listener),
      dispose: () => dispose(),
    };
  };
});

test("it uses the environment of the active script without asking", async () => {
  activeScript(write("developerTools/bmlLibrary/calc/calc.bml", ""));
  await show();
  assert.deepEqual([picks, requests], [[], [{ method: "argano/skippedChecks", folder: env }]]);
  assert.match(panels[0].html, /Acme \/ DEV, test environment/);
});

test("it uses the folder with the marker file, also when only a folder inside it is open", async () => {
  const lib = join(env, "developerTools");
  write(".bmlenv.json", JSON.stringify({ customer: "Acme", environment: "DEV" }));
  activeScript(write("developerTools/bmlLibrary/calc/calc.bml", ""));
  stub.workspace.workspaceFolders = [{ uri: uri(lib) }];
  await show();
  activeScript(undefined);
  await show();
  assert.deepEqual(requests.map((r) => r.folder), [env, env]);
});

test("it asks when no script is active, and uses the clicked row of the Explorer without asking", async () => {
  await show();
  assert.deepEqual(picks, ["Choose the environment to show the skipped checks of"]);
  activeScript(join(root, "other.bml"));
  await show();
  assert.equal(picks.length, 2, "a script outside every environment");
  await show({ customerName: "Acme", environmentName: "DEV" });
  assert.equal(picks.length, 2);
  assert.deepEqual([panels.length, panels[0].reveals, requests.length], [1, 2, 3], "one page, read again each time");
});

test("Refresh reads again, and a failed read keeps the page with its button and says so", async () => {
  await show();
  answer = async () => ({ ignoredWarnings: [rowAt(1), rowAt(2)], unverifiedVariables: [], turnedOff: [] });
  await panels[0].send({ type: "refresh" });
  assert.match(panels[0].html, /Ignored warnings \(2\)/);
  answer = () => Promise.reject(new Error("stopped"));
  panels[0].html = "";
  await panels[0].send({ type: "refresh" });
  assert.match(panels[0].html, /Ignored warnings \(2\)/);
  assert.match(seen.messages.join(), /Could not list the skipped checks/);
});

test("it opens a rules file above the environment only when the page lists it", async () => {
  answer = async () => ({ ignoredWarnings: [], unverifiedVariables: [], turnedOff: [{ path: "../../.bmlrules.json", kind: "rule", what: "print-statement" }] });
  await show();
  await panels[0].send({ type: "openRulesFile", path: "../../../secret.json" });
  await panels[0].send({ type: "openRulesFile", path: "../../.bmlrules.json" });
  assert.deepEqual(seen.commands.filter(([id]) => id === "vscode.open").map(([, u]) => (u as { fsPath: string }).fsPath), [join(root, ".bmlrules.json")]);
});

test("it opens a script only inside the environment's folder", async () => {
  const opened: string[] = [];
  stub.window.showTextDocument = async (document: { uri: { fsPath: string } }) => {
    opened.push(document.uri.fsPath);
    throw new Error("the stand-in has no editor");
  };
  const script = write("developerTools/bmlLibrary/calc/calc.bml", "x = 1;\n");
  await show();
  await panels[0].send({ type: "openScript", path: "../../secret.bml", line: 1 });
  await panels[0].send({ type: "openScript", path: "developerTools/bmlLibrary/calc/calc.bml", line: 1 });
  assert.deepEqual(opened, [script]);
  assert.match(seen.logs.join(), /Refused to open path outside environment/);
  assert.match(seen.messages.join(), /may have been moved or deleted\. Look for it in the File Explorer, then /, "what went wrong and what to do next");
});
