// The Script panel on real files: its tabs, what it sends to the page, and what its buttons run. All names are made up.
import { after, afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { LibraryUse } from "../../src/shared/library-users.ts";
import { env, output, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { applyDeps } from "../helpers/versions.ts";

type Any = Record<string, unknown>;
const stub = (globalThis as unknown as { vscodeStub: Record<string, Any> }).vscodeStub;
const nothing = () => ({ dispose: () => undefined });
const content: { provideTextDocumentContent: (uri: unknown) => string }[] = [];
const on: Record<string, (event: unknown) => void> = {};
const listen = (name: string) => (run: (event: unknown) => void) => ((on[name] = run), { dispose: () => undefined });
Object.assign(stub.workspace, {
  createFileSystemWatcher: () => ({ onDidCreate: nothing, onDidDelete: nothing, onDidChange: nothing, dispose: () => undefined }),
  registerTextDocumentContentProvider: (_scheme: string, provider: (typeof content)[number]) => (content.push(provider), nothing()),
  onDidChangeTextDocument: listen("text"),
  onDidCloseTextDocument: listen("close"),
});
Object.assign(stub.window, {
  onDidChangeActiveTextEditor: listen("editor"),
  onDidChangeTextEditorSelection: listen("selection"),
  visibleTextEditors: [],
  tabGroups: { all: [], activeTabGroup: { activeTab: undefined } },
  showTextDocument: async (target: { uri?: { fsPath: string }; fsPath?: string }) => void seen.opened.push(target.fsPath ?? target.uri?.fsPath ?? ""),
});
(stub.Uri as Any).file = (path: string) => uriOf(path);
(stub.Uri as Any).from = (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` });

const { registerConflicts } = await import("../../src/client/commands/conflicts.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { registerScriptPanel, showScriptPanel } = await import("../../src/client/script-panel.ts");
const { ScriptReviewTab } = await import("../../src/client/script-review-tab.ts");
const { panelTabReady } = await import("../../src/client/panel-link.ts");
const { scriptResults } = await import("../../src/client/script-results.ts");
const { storedReview } = await import("../helpers/review.ts");

const LIB = "developerTools/bmlLibrary";
const TAX = `${LIB}/tax/tax.bml`;
const RATE = `${LIB}/rate/rate.bml`;
const META = JSON.stringify({ name: "Tax", variableName: "tax", description: "Adds tax", returnType: "String", parameters: [] });

let subscriptions: { dispose: () => void }[] = [];
let deps: ReturnType<typeof applyDeps>;
let reviews: InstanceType<typeof ScriptReviewTab>;
let reviewAgain: () => Promise<void>;
let answer: string | undefined;
let use: LibraryUse;
let asked: number;

const uriOf = (path: string) => ({ fsPath: path, scheme: "file", path: path.replaceAll("\\", "/"), toString: () => path }) as never;
const settle = (ms = 60): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const state = (): string => JSON.stringify([seen.pages.map((p) => [p.html().length, p.posted.length]), seen.commands.length, seen.opened.length, seen.messages.length]);
/** Waits until `work` had an effect and nothing changes any more; a slow computer takes longer. */
async function settled(work: () => unknown): Promise<void> {
  let last = state();
  await work();
  for (let i = 0; i < 50 && state() === last; i++) await settle(20);
  for (last = ""; last !== state() || seen.pages.at(-1)?.html() === ""; await settle()) last = state();
}
/** Longer than the panel waits after a change, and on a busy computer until `isReady`. The checks after it say what is wrong when it never is. */
async function later(isReady: () => boolean): Promise<void> {
  await settle(420);
  for (let i = 0; i < 100 && !isReady(); i++) await settle(50);
}
const page = (): OpenPage => seen.pages.at(-1) ?? assert.fail("no panel");
/** What the page got, without the list of scripts that call the library, which comes in its own time. */
const tabMessages = (): Any[] => page().posted.filter((m) => (m as Any).type !== "users") as Any[];
const parts = (): Record<string, string> => Object.assign({}, ...page().posted.filter((m) => (m as Any).type === "parts").map((m) => (m as { parts: object }).parts));
const say = async (message: Any, script: string): Promise<void> => {
  await settled(() => page().send({ ...message, script }));
};

beforeEach(async () => {
  for (const s of subscriptions) s.dispose();
  subscriptions = [];
  reset();
  answer = undefined;
  asked = 0;
  use = { usedBy: null, uses: [] };
  stub.window.showWarningMessage = async (text: string, ...rest: unknown[]) => (seen.messages.push(text), rest.includes(answer) ? answer : undefined);
  const service = new EnvironmentService({ get: async () => "secret" } as never, output);
  deps = applyDeps(service);
  reviewAgain = async () => undefined;
  reviews = new ScriptReviewTab(output, { reviewAgain: () => reviewAgain(), retryRewrite: async () => undefined, cancelRewrite: () => undefined, saved: async () => null });
  registerConflicts({ subscriptions } as never, { ...deps, service, output });
  registerScriptPanel({ subscriptions } as never, output, { ...deps, service, output, reviews, libraryUse: async () => (asked++, use) } as never);
});
afterEach(() => assert.deepEqual(seen.logs, [], "nothing failed quietly"));
after(() => subscriptions.forEach((s) => s.dispose()));

async function openTax(): Promise<string> {
  const path = write(TAX, "total = 1;\nreturn string(total);\n");
  write(`${LIB}/tax/tax-meta.json`, META);
  await settled(() => assert.equal(showScriptPanel(uriOf(path)), true));
  return path;
}

test("a library has six tabs, and going to another one does not load the page again", async () => {
  const path = await openTax();
  const html = page().html();
  assert.deepEqual([...html.matchAll(/role="tab" id="tab-(\w+)"/g)].map((m) => m[1]), ["metadata", "cpq", "code", "review", "document", "versions"]);
  assert.match(html, /data-option="validateOnServer"[\s\S]*data-option="saveToServer"[\s\S]*data-option="deployToServer"/);
  assert.match(html, /Adds tax/);
  await say({ type: "tab", tab: "code" }, path);
  assert.match(parts()["panel-code"], /data-option="convertSelectionToStringBuilder"/);
  await say({ type: "tab", tab: "metadata" }, path);
  assert.equal(page().html(), html, "so what the user types stays");
  assert.equal(seen.pages.length, 1);
});

test("the chosen tab stays when another script becomes active", async () => {
  const tax = await openTax();
  await say({ type: "tab", tab: "versions" }, tax);
  const rate = write(RATE, "return \"\";\n");
  await settled(() => on.editor({ document: { uri: uriOf(rate) }, viewColumn: 1, selection: { active: { line: 0, character: 0 } } }));
  assert.match(page().html(), /id="tab-versions"[^>]*aria-selected="true"/);
  assert.equal(seen.pages.length, 1);
});

test("a button runs the command of the menus, for the script on the page, after going back to its editor", async () => {
  const path = await openTax();
  await say({ type: "option", option: "validateOnServer" }, path);
  assert.deepEqual(seen.opened, [path]);
  const [id, target] = seen.commands.at(-1) ?? [];
  assert.deepEqual([id, (target as { fsPath: string }).fsPath], ["argano.bml.validateOnServer", path]);
  await say({ type: "option", option: "copyVariableName" }, path);
  const [copy, row] = seen.commands.at(-1) ?? [];
  assert.deepEqual([copy, (row as Any).path], ["argano.bml.copyVariableName", path]);
});

test("an option that does not apply, or that does not exist, runs nothing", async () => {
  const path = await openTax();
  // Nothing was fetched, so there is nothing to go back to.
  await say({ type: "option", option: "revertToFetched" }, path);
  await say({ type: "option", option: "deleteCustomer" }, path);
  assert.deepEqual(seen.commands, []);
});

test("the CPQ tab shows the last result, and a line goes to the script", async () => {
  const path = await openTax();
  await say({ type: "tab", tab: "cpq" }, path);
  assert.match(parts()["panel-cpq"], /Nothing was checked or sent/);
  scriptResults.set(path, "server", { title: "Validate", place: "Acme / DEV", passed: false, issues: [{ line: 2, message: "Missing <semicolon>", severity: "error" }], code: "old" });
  await later(() => /Validate: failed/.test(parts()["panel-cpq"]));
  assert.match(parts()["panel-cpq"], /Validate: failed[\s\S]*Missing &lt;semicolon&gt;[\s\S]*data-line="2"/);
  assert.match(parts()["panel-cpq"], /changed since then/);
  await say({ type: "goto", line: 2 }, path);
  assert.deepEqual(seen.opened, [path]);
});

test("a version is previewed before it is restored, and the restore can be undone", async () => {
  const path = await openTax();
  await deps.versions.setFetched(path, { bml: "total = 0;\nreturn string(total);\n", meta: META });
  await say({ type: "tab", tab: "versions" }, path);
  const id = /data-version="toggle" data-id="([^"]+)"/.exec(parts()["panel-versions"])?.[1] ?? assert.fail(parts()["panel-versions"]);
  assert.match(parts()["panel-versions"], /\+1 -1/);
  assert.doesNotMatch(parts()["panel-versions"], /total = 0;/);
  await say({ type: "version", action: "toggle", id }, path);
  assert.match(parts()["panel-versions"], /total = 0;/);
  await say({ type: "version", action: "restore", id }, path);
  assert.match(read(TAX), /total = 1;/, "without an answer nothing changes");
  answer = "Restore";
  await say({ type: "version", action: "restore", id }, path);
  assert.match(read(TAX), /total = 0;/);
  assert.match(deps.versions.backups(path)[0].bml, /total = 1;/);
  assert.match(parts()["panel-versions"], /Your version/);
});

test("two ticked versions are compared, the older one on the left", async () => {
  const path = await openTax();
  await deps.versions.backUp(path, { bml: "first", meta: null });
  await settle(15);
  await deps.versions.backUp(path, { bml: "second", meta: null });
  await say({ type: "tab", tab: "versions" }, path);
  const ids = [...parts()["panel-versions"].matchAll(/data-tick="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  for (const id of ids) await say({ type: "version", action: "tick", id }, path);
  await say({ type: "version", action: "compare" }, path);
  const [id, left, right] = seen.commands.at(-1) ?? [];
  assert.equal(id, "vscode.diff");
  const textOf = (uri: unknown): string => content.map((provider) => provider.provideTextDocumentContent(uri)).find((text) => text !== "") ?? "";
  assert.deepEqual([textOf(left), textOf(right)], ["first", "second"]);
});

test("a review that is ready marks its tab, and only the panel's own review changes the tab", async () => {
  const path = await openTax();
  reviews.set(uriOf(path), storedReview(), null);
  await panelTabReady(uriOf(path), "review", "The review of tax.bml is ready.");
  await later(() => JSON.stringify((tabMessages().at(-1) as Any)?.ready) === `["review"]`);
  assert.deepEqual((tabMessages().at(-1) as Any).ready, ["review"]);
  assert.equal((tabMessages().at(-1) as Any).tab, undefined);
  assert.deepEqual(seen.messages, ["The review of tax.bml is ready."]);

  await say({ type: "tab", tab: "review" }, path);
  assert.match(parts()["panel-review"], /data-action="apply"/);
  assert.deepEqual((tabMessages().at(-1) as Any).ready, []);
  reviewAgain = async () => {
    await say({ type: "tab", tab: "code" }, path);
    await panelTabReady(uriOf(path), "review", "ready again");
  };
  await say({ type: "review", action: "again" }, path);
  await settle(80);
  assert.ok(tabMessages().some((m) => (m as Any).tab === "review"), "the user waited for it here");
  assert.equal(seen.messages.length, 1);
});

test("a page that loads again gets what it missed, and a hidden panel tells that a review is ready", async () => {
  const path = await openTax();
  await say({ type: "loaded" }, path);
  const sent = tabMessages().length;
  assert.equal(sent, 0, "the first page has everything already");
  await say({ type: "tab", tab: "versions" }, path);
  await say({ type: "loaded" }, path);
  await later(() => (tabMessages().at(-1) as Any)?.tab === "versions" && tabMessages().some((m) => (m as Any).type === "update"));
  assert.equal((tabMessages().at(-1) as Any).tab, "versions");
  assert.ok(tabMessages().some((m) => (m as Any).type === "update"), "the form is up to date");

  await page().view(false);
  await panelTabReady(uriOf(path), "versions", "Ready while hidden.");
  assert.ok(seen.messages.includes("Ready while hidden."));
});

test("the list of scripts that call the library says when it cannot be made", async () => {
  use = { usedBy: null, uses: [] };
  const path = await openTax();
  await say({ type: "loaded" }, path);
  await later(() => page().posted.some((m) => /The list is not available/.test(String((m as Any).html))));
  assert.ok(page().posted.some((m) => /The list is not available/.test(String((m as Any).html))));
});

test("the Document tab shows the document as a page, and says when the script changed since", async () => {
  const path = await openTax();
  await say({ type: "tab", tab: "document" }, path);
  assert.match(parts()["panel-document"], /no developer document yet[\s\S]*data-option="createDeveloperDocument"|data-option="createDeveloperDocument"[\s\S]*no developer document yet/);
  const { documentPathOf } = await import("../../src/client/commands/developer-document.ts");
  const at = documentPathOf(path) ?? assert.fail("no place for a document");
  write(at.slice(env.length + 1), "# Developer document: tax\n\n<script>alert(1)</script>\n\n```bml\nother = 1;\n```\n");
  on.text({ document: { uri: uriOf(path) } });
  await later(() => /script changed since/.test(parts()["panel-document"]));
  assert.match(parts()["panel-document"], /<h[1-6][^>]*>Developer document: tax/);
  assert.match(parts()["panel-document"], /script changed since/);
  assert.doesNotMatch(parts()["panel-document"], /<script>/);
  await say({ type: "document", action: "open" }, path);
  assert.equal(seen.commands.at(-1)?.[0], "vscode.openWith");
});

test("the Metadata tab lists the scripts that call the library, and a click opens one at its first call", async () => {
  const rule = write("rules/check.bml", "\nreturn util.tax();\n");
  use = { usedBy: { users: [{ path: rule, name: "<Check>", location: "Commerce > Quotes", lines: [2, 5] }], hidden: 3, rules: "noAllCode" }, uses: [] };
  const path = await openTax();
  const lists = (): Any[] => page().posted.filter((m) => (m as Any).type === "users") as Any[];
  assert.match(page().html(), /id="used-by"/);
  await say({ type: "loaded" }, path);
  const html = String(lists().at(-1)?.html);
  assert.match(html, /Used by \(1\)[\s\S]*&lt;Check&gt;[\s\S]*Commerce &gt; Quotes[\s\S]*2 calls/);
  assert.match(html, /3 scripts of processes that are not selected are not shown/);
  assert.match(html, /data-run="getAllCode"/);
  await say({ type: "used", at: 0 }, path);
  assert.equal(seen.opened.at(-1), rule);
  const { length } = seen.opened;
  await page().send({ type: "used", at: 1, script: path });
  await page().send({ type: "run", command: "workbench.action.quit", script: path });
  assert.equal(seen.opened.length, length, "only what is in the list opens");
  assert.equal(seen.commands.some((c) => JSON.stringify(c).includes("quit")), false);
});

test("a file outside a library keeps to the tabs that work for it", async () => {
  const path = write("notes/loose.bml", "return \"\";\n");
  await settled(() => assert.equal(showScriptPanel(uriOf(path)), true));
  assert.match(page().html(), /not in a CPQ library/);
  assert.equal(showScriptPanel(uriOf(write("notes/readme.md", "x"))), false);
});

test("the panel closes with its script and opens again with the next one", async () => {
  const path = await openTax();
  const editor = { document: { uri: uriOf(path) }, viewColumn: 1, selection: { active: { line: 0, character: 0 } } };
  on.close({ uri: uriOf(path) });
  assert.equal(page().isOpen, false, "its script was closed");
  on.editor(editor);
  await settle();
  assert.equal(seen.pages.length, 2);
});
