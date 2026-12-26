// The Attributes panel from a click in the Explorer to the saved notes and the Markdown made from them.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env, output, read, reset, root, script, seen, setting, write } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import type { BmlTreeNode } from "../../src/client/bml-tree-view.ts";
import { serializeSystemAttributes } from "../../src/shared/system-attributes.ts";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { openAttributesPanel, refreshAttributesPanel } = await import("../../src/client/commands/attributes-panel.ts");
const { analyzeCodeCommand } = await import("../../src/client/commands/analyze-code.ts");

const service = new EnvironmentService({ get: async () => undefined } as never, output);
const attr = (variableName: string, description = "") => ({ variableName, label: `Label ${variableName}`, description, type: "Text", usageType: "General", userDefault: null, dateModified: null });
const attributes = (process: string): string =>
  JSON.stringify({ processVarName: process, transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attr("alfa_t", "First"), attr("beta_t"), attr("bs_id")], transactionLine: [attr("qty_l")] });
const node = { customerName: "Acme", environmentName: "DEV" };
const preselected = { customer: "Acme", environmentName: "DEV" };
const NOTES = "metadata/alpha/attribute-notes.json";
const MARKDOWN = "metadata/alpha/common-variables.md";
const other = join(root, "Acme", "TEST");
let page: OpenPage;

/** There is only one page: the tests share it, as a user does. */
const open = async (from: object = { ...node, processVarName: "alpha" }): Promise<void> => {
  await openAttributesPanel(service, output, from);
  page = seen.pages[0] ?? page;
};
const names = (html: string): string[] => [...html.matchAll(/<tr data-name="(\w+)"/g)].map((m) => m[1]);
/** The page is drawn after the files are read. */
const loaded = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 100));
const key = (list: string): string => JSON.stringify(["Acme", "DEV", list]);
const send = (type: string, more: object): Promise<void> => page.send({ type, key: key("alpha"), level: "header", ...more });

beforeEach(() => {
  reset();
  write("metadata/alpha/attributes.json", attributes("alpha"));
  write("metadata/system-attributes.json", serializeSystemAttributes([{ variableName: "_system_buyside_id", label: "Id", description: "", type: "Text" }]));
});
afterEach(() => rmSync(other, { recursive: true, force: true }));

describe("Attributes panel", () => {
  it("opens the list of the clicked row, in one page", async () => {
    await open();
    assert.match(page.html(), /<option value="alpha" selected>/);
    assert.deepEqual(names(page.html()), ["bs_id", "alfa_t", "beta_t", "qty_l"]);
    await open({ ...node, kind: "attributeSystem" });
    assert.match(page.html(), /<option value="" selected>System/);
    assert.deepEqual(names(page.html()), ["_system_buyside_id"]);
    await page.send({ type: "list", list: "alpha" });
    assert.equal(names(page.html()).length, 4);
    assert.equal(seen.pages.length, 1);
  });

  it("opens from a hover link: the environment of the script, the list of the attribute, and its name in the search once", async () => {
    const scriptPath = join(env, script("alpha", "one_c"));
    await open({ scriptPath, processVarName: "alpha", scope: "mainDocAttributes", name: "beta_t" });
    assert.match(page.html(), /<option value="alpha" selected>/);
    const id = /id="search" type="search" data-find="beta_t" data-find-id="(\d+)"/.exec(page.html())?.[1];
    assert.ok(id);
    await page.send({ type: "refresh" });
    assert.match(page.html(), new RegExp(`data-find-id="${id}"`), "drawn again, the page knows that it searched already");
    await open({ scriptPath, processVarName: "alpha", scope: "mainDocAttributes", name: "beta_t" });
    assert.doesNotMatch(page.html(), new RegExp(`data-find-id="${id}"`), "a second click on the link searches again");
    await open({ scriptPath, processVarName: "alpha", scope: "systemAttributes", name: "_system_buyside_id" });
    assert.match(page.html(), /<option value="" selected>System/);
  });

  it("finds the environment also when its own folder is the open folder", async () => {
    write(".bmlenv.json", JSON.stringify({ customer: "Acme", environment: "DEV", type: "non-prod" }));
    const { workspace } = (globalThis as unknown as { vscodeStub: { workspace: { workspaceFolders: unknown[] } } }).vscodeStub;
    const before = workspace.workspaceFolders;
    workspace.workspaceFolders = [{ uri: { fsPath: env, scheme: "file" } }];
    try {
      await open();
      assert.deepEqual(names(page.html()), ["bs_id", "alfa_t", "beta_t", "qty_l"]);
      await send("describe", { name: "alfa_t", text: "Mine" });
      assert.match(read(NOTES), /Mine/);
    } finally {
      workspace.workspaceFolders = before;
    }
  });

  it("saves a User Description, a mark and the order at once, and writes the Markdown again", async () => {
    await open();
    await send("describe", { name: "alfa_t", text: "Mine | yours" });
    await send("move", { name: "beta_t", move: "top" });
    assert.deepEqual(names((page.posted[page.posted.length - 1] as { html: string }).html), ["beta_t", "bs_id", "alfa_t"]);
    await send("move", { name: "alfa_t", move: "up" });
    await send("mark", { name: "bs_id", wrong: true });
    assert.deepEqual(JSON.parse(read(NOTES)).header, { fixed: ["beta_t", "bs_id", "alfa_t"], attributes: { alfa_t: { userDescription: "Mine | yours" }, bs_id: { wrong: true } } });
    const markdown = read(MARKDOWN);
    assert.match(markdown, /`beta_t`[^\n]*\n\| `alfa_t`[^\n]*Mine \\\| yours/);
    assert.doesNotMatch(markdown, /bs_id/);
  });

  it("a text typed just before another list opened goes to its own list", async () => {
    await open();
    await open({ ...node, kind: "attributeSystem" });
    await send("describe", { name: "alfa_t", text: "Late" });
    assert.match(read(NOTES), /Late/);
  });

  it("is drawn again when its tab comes back, not when only the focus changes", async () => {
    await open();
    const before = page.html();
    await send("describe", { name: "alfa_t", text: "Mine" });
    await page.view(true);
    assert.equal(page.html(), before, "a new page would lose the focus and the place in the list");
    await page.view(false);
    await page.view(true);
    // A busy computer can need longer than one wait.
    for (let i = 0; i < 30 && !page.html().includes(">Mine<"); i++) await loaded();
    assert.match(page.html(), />Mine</);
  });

  it("the System row of the Explorer opens the System list of its own environment", async () => {
    const tree = new BmlTreeDataProvider(service, output, "resources", { shownStatus: async () => null } as never, noTasks, noSearches);
    const child = (parent: BmlTreeNode | undefined, label: string) => tree.getChildren(parent).find((n) => n.label === label)!;
    const system = child(child(child(child(undefined, "Acme"), "DEV"), "Commerce Attributes"), "System");
    await open(system);
    assert.deepEqual(names(page.html()), ["_system_buyside_id"]);
    assert.match(page.html(), /Acme \/ DEV/);
  });

  it("shows the new use counts after Analyze Code", async () => {
    await open();
    write(script("alpha", "a_c"), "x = beta_t;\nreturn x;\n");
    await analyzeCodeCommand(service, output, preselected);
    await refreshAttributesPanel();
    assert.deepEqual(page.posted[page.posted.length - 1], { type: "stale" });
    // The page answers with what is being typed, then asks for the new page.
    await Promise.all([send("describe", { name: "alfa_t", text: "Typing" }), page.send({ type: "refresh" })]);
    assert.match(page.html(), />Typing</);
    assert.deepEqual(names(page.html()), ["bs_id", "beta_t", "alfa_t", "qty_l"]);
  });

  it("a mark set while the page is being drawn again is on the new page", async () => {
    await open();
    const drawn = page.send({ type: "refresh" });
    await new Promise((resolve) => setImmediate(resolve));
    await Promise.all([send("mark", { name: "alfa_t", wrong: true }), drawn]);
    assert.match(page.html(), /data-name="alfa_t"[^]*?<input[^>]*checked[^]*?<\/tr>/);
  });

  it("two quick changes are both kept", async () => {
    await open();
    await Promise.all([send("describe", { name: "alfa_t", text: "One" }), send("describe", { name: "beta_t", text: "Two" })]);
    assert.deepEqual(Object.keys(JSON.parse(read(NOTES)).header.attributes), ["alfa_t", "beta_t"]);
  });

  it("never writes over a notes file it cannot read", async () => {
    write(NOTES, "{ broken");
    await open();
    assert.match(page.html(), /cannot be read/);
    await send("describe", { name: "alfa_t", text: "x" });
    await analyzeCodeCommand(service, output, preselected);
    assert.equal(read(NOTES), "{ broken");
    assert.ok(seen.messages.some((m) => m.includes("cannot be read")), seen.messages.join("\n"));
  });

  it("names the setup step when the attributes are not fetched", async () => {
    await open({ ...node, processVarName: "gamma" });
    assert.match(page.html(), /Step 4: Fetch Commerce Attributes/);
    await page.send({ type: "setup" });
    assert.deepEqual(seen.commands[seen.commands.length - 1], ["argano.bml.manageEnvironments", node]);
  });

  it("Analyze Code counts the uses, keeps the notes, and the panel then hides unused attributes", async () => {
    write(MARKDOWN, "## Header (transaction) Variables\n\n| Variable Name | Label | Type | Description | User Description | Used In |\n| --- | --- | --- | --- | --- | --- |\n| `alfa_t` | L | Text | First | Typed before | 1 |\n");
    write(script("alpha", "a_c"), "x = beta_t;\nreturn x;\n");
    assert.equal(await analyzeCodeCommand(service, output, preselected), true, seen.messages.join("\n"));
    assert.deepEqual(JSON.parse(read(NOTES)).header, { attributes: { alfa_t: { userDescription: "Typed before" } }, uses: { beta_t: 1 } });
    await open();
    assert.deepEqual(names(page.html()), ["bs_id", "beta_t", "alfa_t", "qty_l"]);
    assert.deepEqual([...page.html().matchAll(/data-name="(\w+)" data-unused/g)].map((m) => m[1]), ["alfa_t", "qty_l"]);
  });

  it("copies from another environment only what is empty here, after saying how much", async () => {
    const customers = setting("customers") as { environments: { name: string }[] }[];
    customers[0].environments.push({ ...customers[0].environments[0], name: "TEST" });
    const put = (path: string, text: string): void => {
      mkdirSync(dirname(join(other, path)), { recursive: true });
      writeFileSync(join(other, path), text);
    };
    const theirs = JSON.stringify({ header: { attributes: { alfa_t: { userDescription: "Theirs" }, beta_t: { userDescription: "Theirs", wrong: true } } } });
    put("metadata/alpha/attributes.json", attributes("alpha"));
    put(NOTES, theirs);
    await open();
    await send("describe", { name: "alfa_t", text: "Mine" });
    seen.pick = "TEST";
    await page.send({ type: "copy" });
    assert.ok(seen.messages.includes("Copy 1 User Description, 1 Wrong mark from Acme / TEST?"), seen.messages.join("\n"));
    assert.doesNotMatch(read(NOTES), /Theirs/);
    seen.accept = "Copy";
    await page.send({ type: "copy" });
    assert.deepEqual(JSON.parse(read(NOTES)).header.attributes, { alfa_t: { userDescription: "Mine" }, beta_t: { userDescription: "Theirs", wrong: true } });
    assert.equal(readFileSync(join(other, NOTES), "utf8"), theirs);
  });

  it("escapes what CPQ and the user wrote", async () => {
    write("metadata/alpha/attributes.json", attributes("alpha").replace("First", "<script>x"));
    await open();
    await send("describe", { name: "alfa_t", text: "</textarea><b>" });
    await open();
    assert.doesNotMatch(page.html(), /<script>x|<b>/);
  });

  it("ignores a change for a list it never showed", async () => {
    await open();
    await page.send({ type: "describe", key: key("beta"), level: "header", name: "alfa_t", text: "x" });
    assert.throws(() => readFileSync(join(env, "metadata/beta/attribute-notes.json")));
  });
});
