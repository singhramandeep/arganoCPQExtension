// Libraries whose CPQ name and variable name differ: Compare Libraries, and the versions of a BML Search result. All names are made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { env, output, reset, seen, write } from "../helpers/vscode-stub.ts";
import { noTasks } from "../helpers/no-tasks.ts";
import { planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { searchResults } from "../../src/shared/bml-search.ts";
import type { BmlSearchResult } from "../../src/shared/bml-search.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlSearches } = await import("../../src/client/commands/bml-search.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { compareLibraries, compareLibrariesCommand, unknownProcesses } = await import("../../src/client/commands/compare-libraries.ts");
const { ResultVersions } = await import("../../src/client/result-versions.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const ROW = { customerName: "Acme", environmentName: "DEV" };
const item = (path: string, scriptText: string) => ({ path, scriptText, dateAdded: "2026-01-02", dateModified: "2026-02-03" });
const RATE = "Util Library Function : Get Rate";
const TOTAL = "Commerce Library Function : Quote Flow : Transaction : Quote Total";
const RULE = "Commerce Process : Quote Flow : Validations : Check";
const ONLY_THERE = "Util Library Function : Send Mail";

function library(folder: string, variableName: string, name: string, code: string): string {
  write(`${folder}/${variableName}/${variableName}-meta.json`, JSON.stringify({ name, variableName }));
  return write(`${folder}/${variableName}/${variableName}.bml`, code);
}
const UTIL = "developerTools/bmlLibrary";
const COMMERCE = "commerceAndDocuments/processDefinition/alpha/transaction/libraries";

function allCode(items: ReturnType<typeof item>[]): void {
  const { files } = planAllCode(items);
  for (const { segments, text } of files) write(`all-code/${segments.join("/")}`, text);
  write("all-code/all-code-index.json", serializeAllCodeIndex(files, new Map([["Quote Flow", "alpha"]])));
}

beforeEach(async () => {
  reset();
  const [customer] = service.customers();
  const commerceProcesses = [{ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine" }];
  await service.saveCustomers([{ ...customer, environments: [{ ...customer.environments[0], commerceProcesses }] }]);
  library(UTIL, "getRate", "Get Rate", "return 1;");
  library(COMMERCE, "quoteTotal_c", "Quote Total", "return 2; // edited");
  library(COMMERCE, "newOne_c", "New One", "return 3;");
  allCode([item(RATE, "return 1;"), item(TOTAL, "return 2;"), item(RULE, "return 4;"), item(ONLY_THERE, "return 5;")]);
});

test("Compare Libraries names what is missing where, and its numbers add up", async () => {
  const [util, commerce] = compareLibraries(env, [{ name: "alpha", title: "Quote Flow (alpha)" }]);
  assert.deepEqual(util.pairs.map((p) => [p.state, p.local?.variableName, p.allCode?.name]), [["same", "getRate", "Get Rate"], ["onlyAllCode", undefined, "Send Mail"]]);
  assert.deepEqual(commerce.pairs.map((p) => [p.state, p.local?.variableName, p.allCode?.name]), [["onlyLocal", "newOne_c", undefined], ["different", "quoteTotal_c", "Quote Total"]]);

  const statuses = { shownStatus: async () => ({ words: "New <b>" }) } as never;
  assert.equal(await compareLibrariesCommand({ service, statuses, state: { get: () => undefined } }, ROW), true);
  const page = seen.pages[0];
  assert.match(page.html(), /<td>Quote Flow \(alpha\)<\/td><td>2<\/td><td>1<\/td><td>0<\/td><td>1<\/td><td>1<\/td><td>0<\/td><td>0<\/td>/);
  assert.match(page.html(), /Only in All Code \(1\)/);
  assert.ok(!page.html().includes("New <b>"));
  await page.send({ type: "compare", key: "1/1" });
  assert.equal(seen.commands.at(-1)?.[0], "vscode.diff");
  await page.send({ type: "open", key: "0/9" });
  assert.equal(seen.commands.at(-1)?.[0], "vscode.diff", "a row that does not exist does nothing");
});

test("Compare Libraries says which processes it cannot compare", async () => {
  assert.deepEqual(unknownProcesses(env), []);
  write("all-code/all-code-index.json", serializeAllCodeIndex(planAllCode([item(TOTAL, "return 2;")]).files, new Map()));
  assert.deepEqual(unknownProcesses(env), ["Quote Flow"]);
  await compareLibrariesCommand({ service, statuses: { shownStatus: async () => null } as never, state: { get: () => undefined } }, ROW);
  assert.match(seen.pages[0].html(), /The variable name of Quote Flow is not known/);
});

test("a name that is also in another folder of the process is not certain, in the comparison and in the search", () => {
  const items = [item(TOTAL, "return 2;"), item("Commerce Library Function : Quote Flow : Transaction Line : Quote Total", "return 9;")];
  allCode(items);
  const [, commerce] = compareLibraries(env, [{ name: "alpha", title: "" }]);
  assert.equal(commerce.pairs.filter((p) => p.state === "notCertain").length, 3);
  assert.deepEqual(versionsOf(items), ["allCode true", "allCode true"]);
});

test("the Explorer names downloaded libraries as All Code does, and marks in All Code what was downloaded", async () => {
  library(COMMERCE, "getRate", "Get Rate", "return 7;");
  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null }, noTasks, new BmlSearches(service, output, { get: () => undefined, update: async () => undefined } as never));
  const itemAt = async (path: string) => {
    const row = tree.rowOf(path);
    assert.ok(row, path);
    return { row, item: await tree.getTreeItem(row) };
  };
  const { row } = await itemAt(`${env}/${COMMERCE}/quoteTotal_c/quoteTotal_c.bml`);
  assert.deepEqual([row.label, row.description, row.variableName], ["Quote Total.bml", "quoteTotal_c", "quoteTotal_c"]);
  const same = await itemAt(`${env}/all-code/Util Library Function/Get Rate.bml`);
  assert.deepEqual([same.item.description, same.item.contextValue], ["1 line · in Util Libraries", "bmlAllCodeDownloaded"]);
  assert.equal(same.item.tooltip, undefined, "VS Code asks for it when the mouse is on the row");
  assert.match((tree.resolveTreeItem(same.item, same.row).tooltip as { value: string }).value, /Also in Util Libraries as getRate[\s\S]*return /, "with the first lines of code");
  const different = await itemAt(`${env}/all-code/Commerce Library Function/Quote Flow/Transaction/Quote Total.bml`);
  assert.equal(different.item.description, "1 line · in Commerce, different code");
  const onlyThere = await itemAt(`${env}/all-code/Util Library Function/Send Mail.bml`);
  assert.deepEqual([onlyThere.item.description, onlyThere.item.contextValue], ["1 line", "bmlAllCodeScript"]);
});

test("Compare Libraries needs All Code", async () => {
  reset();
  assert.equal(await compareLibrariesCommand({ service, statuses: {} as never, state: { get: () => undefined } }, ROW), false);
});

const versionsOf = (items: ReturnType<typeof item>[]): (string | null)[] => {
  const versions = new ResultVersions(env);
  return searchResults(items).map((r) => {
    const local = versions.localOf(r);
    return local === null ? null : `${local.kind} ${local.isSame}`;
  });
};

test("a result finds the library by its CPQ name, else the file of All Code, and says whether the code is the same", () => {
  assert.deepEqual(versionsOf([item(RATE, "return 1;"), item(TOTAL, "return 2;"), item(RULE, "return 4;"), item(ONLY_THERE, "return 6;"), item("Util Library Function : Unknown", "x")]), [
    "library true",
    "library false",
    "allCode true",
    "allCode false",
    null,
  ]);
  write("open-workspace/Commerce Process/Quote Flow/Validations/Check.bml", "return 44;");
  assert.deepEqual(versionsOf([item(RULE, "return 4;")]), ["copy false"], "the user's copy comes first");
});

const local = async (text: string, onServer: BmlSearchResult[] = [], selected: ReadonlySet<string> | null = null) =>
  (await new ResultVersions(env).searchLocal((code) => code.toLowerCase().includes(text.toLowerCase()), onServer, selected as never, new AbortController().signal)).map((r) => `${r.onlyLocal?.kind} ${r.name}`).sort();

test("the search on this computer finds each script once, in the version that counts, and not what the server returned", async () => {
  assert.deepEqual(await local("RETURN"), ["allCode Check", "allCode Send Mail", "library Get Rate", "library New One", "library Quote Total"]);
  assert.deepEqual(await local("edited"), ["library Quote Total"]);
  assert.deepEqual(await local("return", searchResults([item(TOTAL, "return 2;"), item(RATE, "return 1;")])), ["allCode Check", "allCode Send Mail", "library New One"]);
  assert.deepEqual(await local("return", [], new Set(["other"])), ["allCode Send Mail", "library Get Rate"], "nothing of a process that is not selected");
  write("open-workspace/Commerce Process/Quote Flow/Validations/Check.bml", "nothing here");
  assert.deepEqual(await local("return 4"), [], "the copy counts, not the older file of All Code");
});

test("the page and the Explorer show both versions of a result that differs, and open the right one", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ items: [item(TOTAL, "return 2;"), item(RATE, "return 1;")], hasMore: false }), { status: 200, headers: { "content-type": "application/json" } }));
  const kept = new Map<string, unknown>();
  const state = { get: (key: string) => kept.get(key), update: async (key: string, value: unknown) => void kept.set(key, value) };
  const searches = new BmlSearches(service, output, state as never);
  t.after(() => searches.dispose());
  await searches.run(ROW);
  const page = seen.pages[0];
  assert.doesNotMatch(page.html(), /id="alsoLocal" checked/);
  await page.send({ type: "search", all: "return", newestFirst: false, alsoLocal: true });
  const html = page.html();
  assert.match(html, /id="alsoLocal" checked/);
  assert.deepEqual([...kept.values()], [{ [Object.keys(kept.values().next().value as object)[0]]: true }], "only the choice is remembered");
  assert.ok(!JSON.stringify([...kept]).includes("return"));
  assert.match(html, /Quote Flow \(alpha\)/);
  assert.match(html, /Downloaded library: different code/);
  assert.match(html, /Downloaded library: the same code/);
  assert.match(html, /3 of them only on this computer/);
  assert.equal(html.match(/data-version="compare"/g)?.length, 1);

  await page.send({ type: "openLocal", index: 0 });
  assert.equal(seen.commands.at(-1)?.[0], "argano.bml.openInExplorer");
  assert.match(String((seen.commands.at(-1)?.[1] as { fsPath: string }).fsPath), /quoteTotal_c\.bml$/);

  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null } as never, noTasks, searches);
  type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;
  let rows: Node[] = tree.getChildren(undefined);
  for (const label of ["Acme", "DEV", "BML", "Global BML Workspace", "BML Search"]) rows = tree.getChildren(rows.find((n) => n.label === label));
  rows = rows.filter((n) => n.resultIndex !== undefined);
  assert.match(rows[0].description ?? "", /^different on this computer/);
  assert.deepEqual(tree.getChildren(rows[0]).map((n) => [n.label, n.side]), [["On the CPQ server", "server"], ["On this computer", "local"]]);
  assert.deepEqual(tree.getChildren(rows[1]), []);
  assert.match(rows[2].description ?? "", /^only on this computer/);
});

test("scripts of a rule with one name are shown by what they return, and by number without a return", async () => {
  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null }, noTasks, new BmlSearches(service, output, { get: () => undefined, update: async () => undefined } as never));
  const folder = "all-code/Commerce Process/Quote Flow/Constraint Rule Action";
  const long = `return "${"x".repeat(80)}"`;
  const paths = ["return boards;", "a = 1;", `${long};`].map((code, i) => write(`${folder}/Boards${["", " (duplicate)", " (duplicate 2)"][i]}.bml`, code));
  const items = await Promise.all(paths.map(async (path) => {
    const row = tree.rowOf(path)!;
    const item = await tree.getTreeItem(row);
    return { ...item, about: (tree.resolveTreeItem({ ...item }, row).tooltip as { value: string }).value };
  }));
  assert.deepEqual(items.map(({ label, description }) => [label, description]), [["return boards", "Script 1 · 1 line"], ["Script 2", "1 line"], [`return "${"x".repeat(51)}…`, "Script 3 · 1 line"]]);
  assert.ok(items[2].about.includes(long), "the tooltip has all of it");
});

test("the row of a script is found with its parents, and names show the CPQ name", async () => {
  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null } as never, noTasks, { of: () => undefined });
  const pathOf = (path: string): string[] => {
    const labels: string[] = [];
    for (let row = tree.rowOf(path) ?? undefined; row !== undefined; row = tree.getParent(row)) labels.unshift(row.label);
    return labels;
  };
  const file = library(COMMERCE, "quoteTotal_c", "Quote Total", "return 2;");
  assert.deepEqual(pathOf(file), ["Acme", "DEV", "BML", "Commerce", "Quote Flow (alpha)", "Quote Total.bml"]);
  const rule = write("all-code/Commerce Process/Quote Flow/Validations/Check.bml", "return 4;");
  assert.deepEqual(pathOf(rule), ["Acme", "DEV", "BML", "Global BML Workspace", "All Code [WIP]", "Commerce", "Quote Flow (alpha)", "Validation Rule", "Check", "Check.bml"]);
  const parent = tree.getParent(tree.rowOf(rule)!);
  const iconOf = async (row: typeof parent) => ((await tree.getTreeItem(row!)).iconPath as { id: string }).id;
  assert.deepEqual([await iconOf(parent), await iconOf(tree.getParent(parent!))], ["law", "folder"], "a rule does not look like a folder");
  assert.equal(tree.rowOf(`${env}/none/none.bml`), null);
});
