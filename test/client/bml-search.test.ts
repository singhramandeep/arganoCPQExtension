// BML Search: the results as rows and blocks, and the Global BML Workspace in the Explorer.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { output, reset, write } from "../helpers/vscode-stub.ts";
import { noTasks } from "../helpers/no-tasks.ts";
import { searchResults } from "../../src/shared/bml-search.ts";
import type { BmlSearch } from "../../src/shared/bml-search.ts";
import { blocksHtml, bmlSearchHtml, tableHtml } from "../../src/client/webviews/bml-search-html.ts";
import type { BmlSearchHtmlInput } from "../../src/client/webviews/bml-search-html.ts";

import { newView, NO_FILTERS, rowsOf, SHOWN_LIMIT, withAll, withPreview, withSort, withTick } from "../../src/shared/search-table.ts";

import { countLines } from "../../src/shared/script-size.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");

const item = (path: string, scriptText: unknown = "return 1;") => ({ path, scriptText, dateAdded: "2026-01-02", dateModified: "2026-02-03" });

test("a result says its kind and its process or product, in the order of CPQ", () => {
  const results = searchResults([
    item("Commerce Process : Quote A : Validations : Check"),
    item("Function with id 12 not found."),
    item("Configuration Rule Comment :  Price Comment : allEquipment:lamps : Pricing Rule (Base)"),
    item("Commerce Library Function : Quote A : Transaction : Totals"),
    item("Util Library Function : Get Rate"),
    item("Util Library Function : No code", null),
  ]);
  assert.deepEqual(results.map(({ name, kind, place }) => [name, kind, place]), [
    ["Check", "Validations", "Quote A"],
    ["Pricing Rule (Base)", "Configuration Rule Comment - Price Comment", "allEquipment:lamps"],
    ["Totals", "Commerce Library Function", "Quote A"],
    ["Get Rate", "Util Library Function", ""],
  ]);
});

const TERMS = { all: ["<b>"], any: [], none: [], newestFirst: true };
const search = (count: number): BmlSearch => ({ ...TERMS, text: "<b>", hidden: 0, results: searchResults(Array.from({ length: count }, (_, i) => item(`Util Library Function : lib${i}`, `return "<i>${i}</i>";`))) });
const html = (count: number): string => pageOf({ search: search(count) });
const pageOf = (input: Partial<BmlSearchHtmlInput>): string => {
  const rows = rowsOf(input.search?.results ?? [], () => null);
  return bmlSearchHtml({ query: TERMS, search: null, state: { kind: "ready" }, place: { customer: "Acme", environment: "DEV", type: "non-prod" }, versionOf: () => null, rows, view: newView(rows), saved: { searches: [], openId: null, draft: { name: "", description: "", callToAction: "", query: TERMS, filters: NO_FILTERS, sort: null, pairs: [], selection: null }, remember: false, isDirty: false, hasAi: true, unused: [] }, nonce: "n", cspSource: "c", ...input }).split("<script")[0];
};

test("saving comes after the search: hidden before it, a closed panel above the table after it, and no document without a saved search", () => {
  assert.match(pageOf({}), /<div id="after" data-open="" hidden>/);
  assert.match(pageOf({ search: search(1), state: { kind: "searching" } }), /<div id="after" data-open="" hidden>/);
  const page = html(1);
  const order = ["<form>", 'id="after" data-open="">', '<details class="fold" data-fold="save"><summary>', 'id="request" hidden>', "Results</h2>"].map((text) => page.indexOf(text));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)), order.join());
  const failed = (openId: string | null): string => pageOf({ state: { kind: "failed", message: "No answer" }, saved: { searches: [{ id: "a", name: "Mine" }], openId, draft: { name: "Mine", description: "", callToAction: "", query: TERMS, filters: NO_FILTERS, sort: null, pairs: [], selection: null }, remember: false, isDirty: true, hasAi: true, unused: [] } });
  assert.match(failed("a"), /id="after" data-open="a">[^]*Unsaved changes/, "an open saved search can still be saved");
  assert.match(failed(null), /id="after" data-open="" hidden>/);
  assert.match(html(0), /<details class="fold" data-fold="save">/, "also when nothing was found");
  assert.doesNotMatch(page, /id="savedList"/, "there is nothing to choose yet");
});

test("the boxes for the name are folded, but never when one has text", () => {
  assert.match(html(1), /<details class="fold" data-fold="names"><summary>/);
  assert.match(pageOf({ query: { ...TERMS, names: { all: [], any: [], none: ["old"] } } }), /<details class="fold" data-fold="names" open>/);
});

test("the page has one escaped block, one copy button and one edit button per result", () => {
  const page = html(2);
  assert.equal(page.match(/<pre>/g)?.length, 2);
  assert.deepEqual([...page.matchAll(/data-copy="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
  assert.deepEqual([...page.matchAll(/data-edit="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
  assert.match(page, /&lt;i&gt;1&lt;\/i&gt;/);
  assert.doesNotMatch(page, /<i>|<b>/);
  assert.doesNotMatch(page, /data-page/);
});

test("up to 200 selected scripts are on one page, and above that the page says so", () => {
  assert.equal(html(SHOWN_LIMIT).match(/<pre>/g)?.length, SHOWN_LIMIT);
  assert.doesNotMatch(html(SHOWN_LIMIT), /are shown\./);
  const page = html(SHOWN_LIMIT + 1);
  assert.equal(page.match(/<pre>/g)?.length, SHOWN_LIMIT);
  assert.match(page, /The first 200 of 201 selected scripts are shown\./);
  assert.equal(page.match(/data-tick=/g)?.length, SHOWN_LIMIT + 1, "the table has every script");
});

test("the keyword is marked in the code, and the code around it and in it stays escaped", () => {
  const found = { ...search(1), all: ["<I>"], any: ["return"] };
  const code = /<pre>(.*?)<\/pre>/s.exec(pageOf({ search: found }))?.[1];
  assert.equal(code, `<mark>return</mark> "<mark>&lt;i&gt;</mark>0&lt;/i&gt;";`.replaceAll('"', "&quot;"));
});

test("a preview opens below its row, one at a time, with the lines around the keyword, their numbers and a way to open the script", () => {
  const code = Array.from({ length: 100 }, (_, i) => (i === 49 ? 'x = "<b>";' : `y = ${i};`)).join("\n");
  const found: BmlSearch = { ...search(0), results: searchResults([item("Util Library Function : one", code), item("Util Library Function : two", code)]) };
  const rows = rowsOf(found.results, () => null);
  const view = withPreview(newView(rows), 1);
  const html = tableHtml(found, rows, view, () => null);
  assert.equal(html.match(/<pre>/g)?.length, 1);
  assert.match(html, /<span class="soft"> {2}50<\/span> {2}x = &quot;<mark>&lt;b&gt;<\/mark>&quot;;/);
  assert.doesNotMatch(html, /y = 10;/, "far from the keyword");
  assert.match(html, /data-preview="1" aria-expanded="true"/);
  assert.match(html, /data-preview="0" aria-expanded="false"/);
  assert.match(html, /data-version="openServer" data-index="1"/);
  assert.equal(withPreview(view, 0).preview, 0);
  assert.equal(withPreview(view, 1).preview, null);
});

test("a result shows its lines, those of the other version when it differs, and the rule without its group", () => {
  const [rule] = searchResults([item("Configuration Rule Action : allEquipment:lamps : Constraint Rule (Size)", "// a\nreturn 1;\n")]);
  const found: BmlSearch = { ...search(0), results: [{ ...rule, size: countLines(rule.code) }] };
  const versionOf = () => ({ kind: "copy" as const, path: "x", isSame: false, size: countLines("return 1;") });
  const rows = rowsOf(found.results, versionOf);
  const table = tableHtml(found, rows, newView(rows), versionOf);
  assert.match(table, /<td title="Constraint Rule \(Size\)">Size<\/td>/);
  assert.match(table, /<td title="On the CPQ server: 2 lines: 1 code, 1 comment, 0 blank\nOn this computer: 1 line: 1 code, 0 comment, 0 blank">2<\/td>/);
  const block = blocksHtml(found, rows, newView(rows), versionOf);
  assert.match(block, /1\. Size</);
  assert.match(block, /Constraint Rule \(Size\)/, "the CPQ path is whole");
  assert.match(block, /On this computer: 1 line: 1 code/);
  assert.equal(rowsOf(found.results, () => null)[0].linesAbout, "2 lines: 1 code, 1 comment, 0 blank");
});

test("the results are those that are ticked in the table, in its order", () => {
  const found = search(3);
  const rows = rowsOf(found.results, () => null);
  const shown = (view: ReturnType<typeof newView>): string[] => [...blocksHtml(found, rows, view, () => null).matchAll(/data-copy="(\d+)"/g)].map((m) => m[1]);
  const two = withTick(newView(rows), 1, false);
  assert.deepEqual(shown(two), ["0", "2"]);
  assert.deepEqual(shown(withSort(withSort(two, "name"), "name")), ["2", "0"]);
  const table = (view: ReturnType<typeof newView>): string => tableHtml(found, rows, view, () => null);
  assert.match(table(two), /2 of 3 selected/);
  const none = withAll(rows, two, false);
  assert.match(table(none), /data-show="1" disabled/);
  assert.match(blocksHtml(found, rows, none, () => null), /No script is selected/);
});

test("the page opens with the form alone, keeps what was typed, and says when it searches or fails", () => {
  const empty = pageOf({});
  assert.match(empty, /<textarea id="all"[^>]*>&lt;b&gt;<\/textarea>/);
  assert.match(empty, /id="newestFirst" checked/);
  assert.doesNotMatch(empty, /<pre>|id="ticked"/);
  assert.match(pageOf({ search: search(1), state: { kind: "searching" } }), /disabled>Searching\.\.\./);
  assert.doesNotMatch(pageOf({ search: search(1), state: { kind: "searching" } }), /<pre>/);
  const failed = pageOf({ search: search(1), state: { kind: "failed", message: "HTTP <500>" } });
  assert.match(failed, /role="alert".*HTTP &lt;500&gt;/);
  assert.doesNotMatch(failed, /<pre>/, "old results would look like the answer");
});

test("the page says how many results of excluded processes it hides", () => {
  assert.match(pageOf({ search: { ...search(1), hidden: 35 } }), /35 results in commerce processes that are not selected are hidden/);
  assert.doesNotMatch(html(1), /not selected/);
});

beforeEach(() => reset());

test("the workspace is always there, and shows All Code and the last search", () => {
  let last: BmlSearch | undefined;
  const service = new EnvironmentService({ get: async () => "secret" } as never, output);
  const tree = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null } as never, noTasks, { of: () => last });
  type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;
  const open = (...path: string[]): Node[] => {
    let nodes = tree.getChildren(undefined);
    for (const label of path) nodes = tree.getChildren(nodes.find((n) => n.label === label));
    return nodes;
  };
  const workspace = ["Acme", "DEV", "BML", "Global BML Workspace"];
  assert.deepEqual(open(...workspace).map((n) => [n.label, n.kind]), [["All Code [WIP]", "allCodeMissing"], ["BML Search", "bmlSearch"], ["Open Workspace", "openWorkspace"]]);

  write("all-code/Commerce Process/Quote A/Validations/Check.bml", "return 1;");
  write("all-code/Function with id 12 not found.bml", "x");
  write("all-code/Configuration Rule Action/allEquipment/Recommendation Rule (Set Voltage).bml", "return 1;");
  last = search(2);
  const [script] = open(...workspace, "All Code [WIP]", "Commerce", "Quote A", "Validation Rule", "Check");
  assert.match(script.path ?? "", /all-code[\\/]Commerce Process[\\/]Quote A[\\/]Validations[\\/]Check\.bml$/);
  assert.deepEqual(open(...workspace, "All Code [WIP]").map((n) => n.label), ["Commerce", "Configuration"]);
  const leaves = (nodes: Node[]): Node[] => nodes.flatMap((n) => (n.kind === "allCodeScript" ? [n] : leaves(tree.getChildren(n))));
  const [voltage] = leaves(open(...workspace, "All Code [WIP]", "Configuration"));
  assert.equal(voltage.label, "Set Voltage.bml");
  assert.match(voltage.path ?? "", /Recommendation Rule \(Set Voltage\)\.bml$/, "the file keeps its name");
  assert.match(voltage.tooltip ?? "", /^Recommendation Rule \(Set Voltage\)/);
  const [saved, ...results] = open(...workspace, "BML Search");
  assert.equal(saved.label, "Saved Searches", "always first");
  assert.deepEqual(results.map((n) => [n.label, n.resultIndex]), [["lib0", 0], ["lib1", 1]]);
  const tooltip = tree.resolveTreeItem({} as never, results[1]).tooltip as { value: string };
  assert.match(tooltip.value, /lib1[\s\S]*Not on this computer[\s\S]*return "<i>1<\/i>";/, "the code, before the script is opened");
});
