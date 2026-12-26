// BML Search: the results as rows and blocks, and the Global BML Workspace in the Explorer.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { output, reset, write } from "../helpers/vscode-stub.ts";
import { noTasks } from "../helpers/no-tasks.ts";
import { searchResults } from "../../src/shared/bml-search.ts";
import type { BmlSearch } from "../../src/shared/bml-search.ts";
import { bmlSearchHtml, RESULTS_PER_PAGE } from "../../src/client/webviews/bml-search-html.ts";
import type { BmlSearchHtmlInput } from "../../src/client/webviews/bml-search-html.ts";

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

const search = (count: number): BmlSearch => ({ text: "<b>", newestFirst: true, hidden: 0, results: searchResults(Array.from({ length: count }, (_, i) => item(`Util Library Function : lib${i}`, `return "<i>${i}</i>";`))) });
const html = (count: number, pageIndex = 0): string =>
  pageOf({ search: search(count), pageIndex });
const pageOf = (input: Partial<BmlSearchHtmlInput>): string =>
  bmlSearchHtml({ query: { text: "<b>", newestFirst: true }, search: null, state: { kind: "ready" }, place: { customer: "Acme", environment: "DEV", type: "non-prod" }, isDownloaded: (r) => r.name === "Library", pageIndex: 0, nonce: "n", cspSource: "c", ...input }).split("<script")[0];

test("the page has one escaped block, one copy button and one edit button per result", () => {
  const page = html(2);
  assert.equal(page.match(/<pre>/g)?.length, 2);
  assert.deepEqual([...page.matchAll(/data-copy="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
  assert.deepEqual([...page.matchAll(/data-edit="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
  assert.match(page, /&lt;i&gt;1&lt;\/i&gt;/);
  assert.doesNotMatch(page, /<i>|<b>/);
  assert.doesNotMatch(page, /data-page/);
});

test("many results are spread over pages", () => {
  const page = html(RESULTS_PER_PAGE + 1, 1);
  assert.equal(page.match(/<pre>/g)?.length, 1);
  assert.match(page, new RegExp(`data-copy="${RESULTS_PER_PAGE}"`));
  assert.match(page, /data-page="0">Previous/);
  assert.match(page, /data-page="2" disabled>Next/);
});

test("the page opens with the form alone, keeps what was typed, and says when it searches or fails", () => {
  const empty = pageOf({});
  assert.match(empty, /id="text" type="search" value="&lt;b&gt;"/);
  assert.match(empty, /id="newestFirst" checked/);
  assert.doesNotMatch(empty, /<pre>|role="status"/);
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
  last = search(2);
  const [script] = open(...workspace, "All Code [WIP]", "Commerce", "Quote A", "Validation Rule", "Validations");
  assert.match(script.path ?? "", /all-code[\\/]Commerce Process[\\/]Quote A[\\/]Validations[\\/]Check\.bml$/);
  assert.deepEqual(open(...workspace, "All Code [WIP]").map((n) => n.label), ["Commerce"]);
  assert.deepEqual(open(...workspace, "BML Search").map((n) => [n.label, n.resultIndex]), [["lib0", 0], ["lib1", 1]]);
});
