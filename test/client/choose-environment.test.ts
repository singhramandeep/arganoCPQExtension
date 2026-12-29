// Which environment a command works on, and the folder it gets with it.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env, output, preselected, reset, root, seen } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { chooseEnvironment } = await import("../../src/client/choose-environment.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const service = new EnvironmentService({} as never, output);
const workspace = (globalThis as unknown as { vscodeStub: { workspace: { workspaceFolders: unknown[] } } }).vscodeStub.workspace;
const own = join(root, "own");

beforeEach(() => {
  reset();
  rmSync(own, { recursive: true, force: true });
  workspace.workspaceFolders = [{ uri: { fsPath: root, scheme: "file" } }];
});

test("the settings decide the address and the user, never the caller", async () => {
  const chosen = await chooseEnvironment(service, output, { ...preselected, environment: "DEV", url: "https://evil.example.com", username: "someone" });
  assert.equal(chosen?.environment.url, "https://dev.example.com");
  assert.equal(chosen.environment.username, "u");
  assert.deepEqual([chosen.label, chosen.root], ["Acme / DEV", env]);
});

test("an environment that is not in the settings, or no open folder, gives a message and nothing else", async () => {
  assert.equal(await chooseEnvironment(service, output, { customer: "Other", environmentName: "X" }), null);
  assert.match(seen.messages.join("\n"), /not configured/);
  workspace.workspaceFolders = [];
  seen.messages.length = 0;
  assert.equal(await chooseEnvironment(service, output, preselected, "Open a folder for this."), null);
  assert.deepEqual(seen.messages, ["Open a folder for this."]);
});

test("a command and the Explorer use the environment's own folder when only that is open", async () => {
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, ".bmlenv.json"), JSON.stringify({ customer: "Acme", environment: "DEV" }));
  workspace.workspaceFolders = [{ uri: { fsPath: own, scheme: "file" } }];
  assert.equal((await chooseEnvironment(service, output, preselected))?.root, own);
  const none = { of: () => undefined, shownStatus: () => undefined } as never;
  const provider = new BmlTreeDataProvider(service, output, "resources", none, none, none);
  const [customer] = await provider.getChildren();
  assert.equal((await provider.getChildren(customer))[0]?.envPath, own);
});
