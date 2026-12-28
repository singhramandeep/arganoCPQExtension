// The Script panel for scripts of All Code and the Open Workspace. All names are made up.
import { after, afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { LibraryUse } from "../../src/shared/library-users.ts";
import { output, reset, seen, write } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { applyDeps } from "../helpers/versions.ts";

type Any = Record<string, unknown>;
const stub = (globalThis as unknown as { vscodeStub: Record<string, Any> }).vscodeStub;
const nothing = () => ({ dispose: () => undefined });
const on: Record<string, (event: unknown) => void> = {};
const listen = (name: string) => (run: (event: unknown) => void) => ((on[name] = run), nothing());
const uriOf = (path: string) => ({ fsPath: path, scheme: "file", path: path.replaceAll("\\", "/"), toString: () => path }) as never;
Object.assign(stub.workspace, {
  createFileSystemWatcher: () => ({ onDidCreate: nothing, onDidDelete: nothing, onDidChange: nothing, dispose: () => undefined }),
  registerTextDocumentContentProvider: nothing,
  onDidChangeTextDocument: listen("text"),
  onDidCloseTextDocument: listen("close"),
});
Object.assign(stub.window, {
  onDidChangeActiveTextEditor: listen("editor"),
  onDidChangeTextEditorSelection: listen("selection"),
  visibleTextEditors: [],
  tabGroups: { all: [], activeTabGroup: { activeTab: undefined } },
  showTextDocument: async (target: { fsPath?: string }) => void seen.opened.push(target.fsPath ?? ""),
});
(stub.Uri as Any).file = (path: string) => uriOf(path);

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { registerScriptPanel, showScriptPanel } = await import("../../src/client/script-panel.ts");
const { ScriptReviewTab } = await import("../../src/client/script-review-tab.ts");

const PRICE = ["Configuration Rule Action", "allEquipment", "lamps", "Pricing Rule (Base).bml"].join("/");
const PRICE_CODE = 'rows = bmql("select Price from Lamp_Prices");\nreturn height;\n';

let subscriptions: { dispose: () => void }[] = [];
let use: LibraryUse;
let asked: string[] = [];

const settle = (ms = 60): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const state = (): string => JSON.stringify([seen.pages.map((p) => [p.html().length, p.posted.length]), seen.commands.length, seen.opened.length]);
async function settled(work: () => unknown): Promise<void> {
  let last = state();
  await work();
  for (let i = 0; i < 50 && state() === last; i++) await settle(20);
  for (last = ""; last !== state() || seen.pages.at(-1)?.html() === ""; await settle()) last = state();
}
const page = (): OpenPage => seen.pages.at(-1) ?? assert.fail("no panel");
const posted = (type: string): Any[] => (page().posted as Any[]).filter((m) => m.type === type);
const parts = (): Record<string, string> => Object.assign({}, ...posted("parts").map((m) => m.parts));
const say = (message: Any, script: string): Promise<void> => settled(() => page().send({ ...message, script }));

beforeEach(() => {
  for (const s of subscriptions) s.dispose();
  subscriptions = [];
  reset();
  asked = [];
  use = { usedBy: { users: [], hidden: 0, rules: "counted" }, uses: [] };
  const service = new EnvironmentService({ get: async () => "secret" } as never, output);
  const reviews = new ScriptReviewTab(output, { reviewAgain: async () => undefined, retryRewrite: async () => undefined, cancelRewrite: () => undefined, saved: async () => null });
  const libraryUse = async ({ path }: { path: string }): Promise<LibraryUse> => (asked.push(path), use);
  registerScriptPanel({ subscriptions } as never, output, { ...applyDeps(service), service, output, reviews, libraryUse } as never);
});
afterEach(() => assert.deepEqual(seen.logs, [], "nothing failed quietly"));
after(() => subscriptions.forEach((s) => s.dispose()));

const attribute = (variableName: string): object => ({ variableName, label: variableName, description: "", type: "Text", displayType: "", required: false, status: "", isArray: false, arraySet: null });

/** A pricing rule of CPQ with the attributes of its product, and the script to open. */
function writePrice(area: "all-code" | "open-workspace", code = PRICE_CODE): string {
  const products = [[], ["lamps"]].map((path, i) => ({ path, label: path[0] ?? "All Products", attributes: [attribute(i === 0 ? "region" : "height")], arraySets: [], isComplete: true }));
  write("metadata/configuration-attributes.json", JSON.stringify({ fetchedAt: "2026-12-26T00:00:00Z", environment: "DEV", families: [{ variableName: "lamps", label: "Lamps", isChosen: true }], isAllProductsKnown: true, products }));
  write("all-code/all-code-index.json", JSON.stringify({ processes: {}, files: { [PRICE]: { location: PRICE.replaceAll("/", " : "), added: "2026-01-02", modified: "2026-02-03" } } }));
  write(`all-code/${PRICE}`, PRICE_CODE);
  return write(`${area}/${PRICE}`, code);
}

test("a script of All Code has all tabs; what CPQ cannot receive is grey, and nothing can be sent", async () => {
  const path = writePrice("all-code");
  await settled(() => assert.equal(showScriptPanel(uriOf(path)), true));
  const html = page().html();
  assert.equal([...html.matchAll(/role="tab" id=/g)].length, 6);
  for (const option of ["validateOnServer", "saveToServer", "deployToServer"]) assert.match(html, new RegExp(`data-option="${option}"[^>]* disabled`));
  assert.match(html, /Use Copy BML and paste it in CPQ/);
  assert.match(html, /Configuration attributes[\s\S]*<code>height<\/code>[\s\S]*Data tables[\s\S]*data-table="Lamp_Prices"/);
  assert.match(html, /data-details="edit"/);
  assert.doesNotMatch(html, /data-action="add"|<div id="used-by"/);
  await page().send({ type: "option", option: "saveToServer", script: path });
  await say({ type: "tab", tab: "cpq" }, path);
  assert.deepEqual(seen.commands, []);
  assert.match(parts()["panel-cpq"], /allEquipment[\s\S]*2026-02-03[\s\S]*data-details="copy"/);
  assert.doesNotMatch(parts()["panel-cpq"], /prePublishCheck/);
  await say({ type: "tab", tab: "versions" }, path);
  assert.match(parts()["panel-versions"], /No earlier versions are stored/);
  assert.doesNotMatch(parts()["panel-versions"], /data-details="reset"/);
  assert.equal(existsSync(path.replace(".bml", "-meta.json")), false, "a read-only script never gets a metadata file");
});

test("in a configuration copy a name is added and put at the cursor, and its file is made then", async () => {
  const path = writePrice("open-workspace", "return height + odd;\n");
  const metaPath = path.replace(".bml", "-meta.json");
  await settled(() => showScriptPanel(uriOf(path)));
  assert.match(page().html(), /<code>odd<\/code>[\s\S]*?Not found in this product/);
  assert.equal(existsSync(metaPath), false);
  await say({ type: "add", list: "configAttributes", name: "region" }, path);
  assert.deepEqual(JSON.parse(readFileSync(metaPath, "utf8")).addedNames, ["region"]);
  const insert = { type: "insert", list: "configAttributes", name: "region" };
  await page().send({ ...insert, script: path });
  assert.equal(readFileSync(path, "utf8"), "return height + odd;\n", "there is no cursor yet");
  const { Position } = stub as unknown as { Position: new (line: number, character: number) => object };
  const textEditor = { document: { uri: uriOf(path) }, selection: { active: new Position(0, 7) }, viewColumn: 1 };
  on.selection({ textEditor });
  on.selection({ textEditor, kind: 3 });
  assert.equal(posted("cursor").length, 0, "VS Code or a command moved the cursor, not the user");
  await settled(() => on.selection({ textEditor, kind: 2 }));
  assert.equal(posted("cursor").length, 1);
  await say(insert, path);
  assert.equal(readFileSync(path, "utf8"), "return regionheight + odd;\n");
  await say({ type: "tab", tab: "versions" }, path);
  assert.match(page().html(), /id="insert-hint"/);
  assert.match(parts()["panel-versions"], /Your copy[\s\S]*Version of CPQ[\s\S]*data-details="showChanges"[\s\S]*data-details="reset"/);
});

test("Open as JSON makes the file of an older configuration copy, and a name that the CPQ version sets and reads gets no warning", async () => {
  const path = writePrice("open-workspace", "return rows + odd;\n");
  write(`open-workspace/${PRICE}`.replace(".bml", "-cpq.json"), JSON.stringify({ location: "x", added: "", modified: "", code: "rows = 1;\nreturn rows;" }));
  await settled(() => showScriptPanel(uriOf(path)));
  const row = (name: string): string => page().html().match(new RegExp(`<li><span><code>${name}<.*?</li>`, "s"))?.[0] ?? "no row";
  assert.match(row("odd"), /Not found in this product/);
  assert.match(row("rows"), /<code>rows<\/code><\/span>/);
  await say({ type: "openText" }, path);
  assert.equal(existsSync(path.replace(".bml", "-meta.json")), true);
});

test("a second drawing while a newly opened script is still read does not leave the page of the script before", async () => {
  const readOnly = writePrice("all-code");
  const copy = writePrice("open-workspace");
  await settled(() => showScriptPanel(uriOf(readOnly)));
  await settled(async () => {
    showScriptPanel(uriOf(copy));
    // Like a drawing that was planned just before: it starts while the first one still reads the files.
    await page().send({ type: "tab", tab: "metadata", script: copy });
  });
  assert.match(page().html(), /data-details="showChanges"/);
});

test("a library of All Code shows who calls its download, or says that it is not downloaded", async () => {
  const path = write("all-code/Util Library Function/tax.bml", "return 1;");
  await settled(() => showScriptPanel(uriOf(path)));
  await say({ type: "loaded" }, path);
  const last = (): string => String(posted("users").at(-1)?.html);
  assert.match(last(), /not downloaded/);
  assert.equal(asked.length, 0);
  const library = write("developerTools/bmlLibrary/tax/tax.bml", "return 1;");
  write("developerTools/bmlLibrary/tax/tax-meta.json", JSON.stringify({ name: "tax", variableName: "tax", description: "", returnType: "Integer", parameters: [] }));
  await say({ type: "loaded" }, path);
  assert.match(last(), /Used by \(0\)/);
  assert.deepEqual(asked.map((p) => p.toLowerCase()), [library.toLowerCase()]);
});
