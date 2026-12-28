// Saved searches on the BML Search page: save, open again, the selection, the AI, and the document. All names here are made up.
import { beforeEach, test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { output, reset, seen } from "../helpers/vscode-stub.ts";

const vscode = await import("vscode");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlSearches } = await import("../../src/client/commands/bml-search.ts");
const { SavedSearches } = await import("../../src/client/saved-searches-store.ts");
const { exportSavedSearch, importSavedSearch } = await import("../../src/client/commands/saved-searches.ts");

type Any = Record<string, unknown>;
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const items = [
  { path: "Util Library Function : one", scriptText: 'u = "/cpq/a";', dateAdded: "2026-01-01", dateModified: "2026-02-01" },
  { path: "Util Library Function : two", scriptText: 'u = "/cpq/b";', dateAdded: "2026-01-02", dateModified: "2026-02-02" },
];
const FORM = { all: "/cpq/", any: "", none: "", nameAll: "", nameAny: "", nameNone: "", newestFirst: false };
const DRAFT = { type: "draft", ...FORM, name: "Rest", description: "Old paths", callToAction: "Replace them", pairs: [{ from: "/cpq/", to: "/cpq/rest/" }, { from: "", to: "" }], remember: true };

/** The dialogs, each with the answers that a test gives. */
const dialogs: { warnings: string[]; answers: unknown[]; input: string | undefined; kind: string; target: string; open: string } = { warnings: [], answers: [], input: undefined, kind: "", target: "", open: "" };
const memory = new Map<string, unknown>();
const state = { get: (key: string) => memory.get(key), update: async (key: string, value: unknown) => void memory.set(key, structuredClone(value)) };

beforeEach(() => {
  reset();
  memory.clear();
  Object.assign(dialogs, { warnings: [], answers: [], input: undefined, kind: "Markdown", target: "", open: "" });
});

async function start(t: TestContext) {
  let found: Any[] = items;
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ items: found, hasMore: false }), { status: 200, headers: { "content-type": "application/json" } }));
  const window = vscode.window as unknown as Any;
  const before = { ...window };
  Object.assign(window, {
    showWarningMessage: async (text: string) => {
      dialogs.warnings.push(text);
      return dialogs.answers.shift();
    },
    showInputBox: async () => dialogs.input,
    showQuickPick: async (list: { label: string }[]) => list.find(({ label }) => label === dialogs.kind),
    showSaveDialog: async () => (dialogs.target === "" ? undefined : vscode.Uri.file(dialogs.target)),
    showOpenDialog: async () => [vscode.Uri.file(dialogs.open)],
    showInformationMessage: async (text: string) => void dialogs.warnings.push(text),
  });
  const saved = new SavedSearches(state as never);
  const searches = new BmlSearches(service, output, state as never, saved);
  t.after(() => {
    searches.dispose();
    Object.assign(window, before);
  });
  await searches.run({ customerName: "Acme", environmentName: "DEV" });
  const page = seen.pages[0];
  return { saved, searches, page, setItems: (next: Any[]) => void (found = next), html: () => page.html(), last: (type: string) => page.posted.filter((m) => (m as Any).type === type).at(-1) as Any };
}

test("a search is saved without code, and opening it runs it again with its selection", async (t) => {
  const { saved, searches, page, setItems, html, last } = await start(t);
  await page.send({ type: "search", ...FORM });
  await page.send(DRAFT);
  await page.send({ type: "tick", index: 1, isOn: false });
  await page.send({ type: "save" });
  const [search] = saved.of("Acme");
  assert.deepEqual([search.name, search.pairs, search.selection?.off], ["Rest", [{ from: "/cpq/", to: "/cpq/rest/" }], ["Util Library Function : two"]]);
  assert.doesNotMatch(JSON.stringify([...memory]), /u = /, "never code");
  assert.equal(last("saved").openId, search.id);
  assert.match((last("saved").parts as Record<string, string>).saveLine, /Saved search: <strong>Rest<\/strong>.*>Saved</);
  await page.send({ type: "tick", index: 0, isOn: false });
  assert.equal(last("dirty").text, "Unsaved changes");

  dialogs.answers = ["Don't Save"];
  setItems([...items, { path: "Util Library Function : three", scriptText: 'u = "/cpq/c";' }]);
  await searches.runSaved("Acme", "DEV", search.id);
  assert.equal(dialogs.warnings.length, 1);
  assert.match(html(), /three\s*<strong>New<\/strong>/);
  assert.deepEqual([...html().matchAll(/data-tick="(\d)"[^>]*?( checked)?>/g)].map((m) => m[2] !== undefined), [true, false, true]);
  assert.match(html(), /Replace them<\/textarea>/);
  assert.match(html(), /<details class="fold" data-fold="save"><summary>/, "closed");
  assert.match(html(), /<details class="fold" data-fold="document" id="request"><summary>Create document <span class="soft" id="callState">· Has a call to action/);
});

test("cancelling the question keeps the page as it is, and a taken name is not used twice", async (t) => {
  const { saved, page, last } = await start(t);
  await page.send(DRAFT);
  await page.send({ type: "save" });
  await page.send({ ...DRAFT, callToAction: "Changed" });
  await page.send({ type: "openSaved", id: "" });
  assert.equal(last("dirty").text, "Unsaved changes");
  assert.match((last("saved").parts as Record<string, string>).saveLine, /Unsaved changes/);
  dialogs.input = "Copy";
  await page.send({ type: "saveAs" });
  assert.deepEqual(saved.of("Acme").map(({ name, callToAction }) => [name, callToAction]), [["Copy", "Changed"], ["Rest", "Replace them"]]);
  dialogs.input = undefined;
  await page.send({ ...DRAFT, name: "rest" });
  await page.send({ type: "save" });
  assert.deepEqual(saved.of("Acme").map(({ name }) => name), ["Copy", "Rest"]);
});

test("the document has the selected results, and old results are searched again first", async (t) => {
  const { page } = await start(t);
  const folder = mkdtempSync(join(tmpdir(), "bml-doc-"));
  dialogs.target = join(folder, "Rest.md");
  dialogs.kind = "Markdown and PDF";
  await page.send({ type: "search", ...FORM });
  await page.send(DRAFT);
  await page.send({ type: "tick", index: 0, isOn: false });
  await page.send({ type: "createDocument" });
  const text = readFileSync(dialogs.target, "utf8");
  assert.match(text, /# Rest[\s\S]*Replace them[\s\S]*Summary: 1 script\b[\s\S]*### 1\. two[\s\S]*u = "\/cpq\/rest\/b";/);
  assert.doesNotMatch(text, /cpq\/a"/);
  assert.ok(existsSync(join(folder, "Rest.pdf")));
  assert.ok(!JSON.stringify(seen.logs).includes("/cpq/"), "nothing of it is logged");

  const now = Date.now();
  t.mock.method(Date, "now", () => now + 16 * 60 * 1000);
  dialogs.answers = ["Search Again", "Replace"];
  await page.send({ type: "createDocument" });
  assert.match(dialogs.warnings.find((w) => w.includes("15 minutes")) ?? "", /Search again/);
  assert.match(readFileSync(dialogs.target, "utf8"), /Summary: 1 script\b[\s\S]*### 1\. two/, "the selection stays");
});

test("an export goes without the selection unless the user wants it, and an import never replaces without a question", async (t) => {
  const { saved, page } = await start(t);
  await page.send({ type: "search", ...FORM });
  await page.send(DRAFT);
  await page.send({ type: "save" });
  const file = join(mkdtempSync(join(tmpdir(), "bml-export-")), "x.json");
  dialogs.target = dialogs.open = file;
  dialogs.answers = ["Without Selection"];
  await exportSavedSearch(saved.of("Acme")[0]);
  assert.doesNotMatch(readFileSync(file, "utf8"), /Library|Acme|DEV/);
  assert.equal(await importSavedSearch(saved, "Acme"), null, "no answer");
  dialogs.answers = [{ title: "Keep Both" }];
  assert.equal((await importSavedSearch(saved, "Acme"))?.name, "Rest (2)");
  assert.equal((await importSavedSearch(saved, "Other"))?.name, "Rest");
  writeFileSync(file, "{}");
  assert.equal(await importSavedSearch(saved, "Other"), null);
  await saved.forget("Acme");
  assert.deepEqual([saved.of("Acme").length, saved.of("Other").length], [0, 1]);
});

test("a saved search that cannot run shows no results of the one before, and keeps its ticks", async (t) => {
  const { saved, page, searches, html } = await start(t);
  await page.send({ type: "search", ...FORM });
  await page.send(DRAFT);
  await page.send({ type: "tick", index: 0, isOn: false });
  await page.send({ type: "save" });
  const [{ id }] = saved.of("Acme");
  dialogs.target = join(mkdtempSync(join(tmpdir(), "bml-none-")), "x.md");
  await page.send({ type: "openSaved", id: "" });
  await page.send({ type: "search", ...FORM });
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 500 }));
  await searches.runSaved("Acme", "DEV", id);
  assert.match(html(), /role="alert"/);
  assert.equal(searches.of("Acme", "DEV"), undefined);
  await page.send({ type: "createDocument" });
  assert.ok(!existsSync(dialogs.target));
  await page.send({ ...DRAFT, description: "Changed" });
  await page.send({ type: "save" });
  assert.deepEqual(saved.of("Acme")[0].selection?.off, ["Util Library Function : one"]);
});

test("a change made elsewhere is taken over, or asked about when this page has changes too", async (t) => {
  const { saved, page, html } = await start(t);
  await page.send({ type: "search", ...FORM });
  await page.send(DRAFT);
  await page.send({ type: "save" });
  await page.send({ ...DRAFT, remember: false });
  await page.send({ type: "save" });
  await page.send({ type: "tick", index: 0, isOn: false });
  const [search] = saved.of("Acme");
  await saved.save("Acme", { ...search, callToAction: "From TEST" }, search.id);
  assert.match(html(), /<textarea id="callToAction"[^>]*>From TEST</, "this page had no changes");
  assert.deepEqual([...html().matchAll(/data-tick="\d+"[^>]*>/g)].map(([box]) => box.includes("checked")), [false, true], "the ticks stay");
  await saved.save("Acme", { ...search, query: { ...search.query, all: ["other"] } }, search.id);
  assert.doesNotMatch(html(), /data-tick=/, "results of the old keywords go");
  await saved.save("Acme", search, search.id);
  await page.send({ ...DRAFT, name: "Typing", callToAction: "Mine" });
  await saved.save("Other", { ...search, name: "Else" });
  await saved.save("Acme", { ...search, callToAction: "TEST again" }, search.id);
  dialogs.answers = [];
  await page.send({ type: "save" });
  assert.match(dialogs.warnings.at(-1) ?? "", /was changed somewhere else/);
  assert.equal(saved.of("Acme")[0].callToAction, "TEST again", "without an answer nothing is replaced");
  dialogs.answers = ["Replace"];
  await page.send({ type: "save" });
  assert.deepEqual(saved.of("Acme").map(({ name, callToAction }) => [name, callToAction]), [["Typing", "Mine"]], "the typed name stayed");
});
