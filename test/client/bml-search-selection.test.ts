// BML Search follows the selected commerce processes, also after the search. All names here are made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { output, reset, seen, settingsChanged, write } from "../helpers/vscode-stub.ts";
import { planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlSearches } = await import("../../src/client/commands/bml-search.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const paths = ["Commerce Process : Quotes : Validations : A", "Commerce Process : Orders : Validations : B", "Util Library Function : C"];

beforeEach(() => {
  reset();
  const { files } = planAllCode(paths.map((path) => ({ path, scriptText: "return 1;" })));
  write("all-code/all-code-index.json", serializeAllCodeIndex(files, new Map([["Quotes", "alpha"], ["Orders", "gamma"]])));
});

async function select(...names: string[]): Promise<void> {
  const [customer] = service.customers();
  const [environment] = customer.environments;
  const commerceProcesses = names.map((processVarName) => ({ processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine" }));
  await service.saveCustomers([{ ...customer, environments: [{ ...environment, commerceProcesses }] }]);
  settingsChanged();
}

test("results of a process that is unticked later disappear, and come back when it is ticked again", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ items: paths.map((path) => ({ path, scriptText: "return 1;" })), hasMore: false }), { status: 200, headers: { "content-type": "application/json" } }));
  const searches = new BmlSearches(service, output);
  t.after(() => searches.dispose());
  const shown = (): (string[] | number | undefined)[] => {
    const search = searches.of("Acme", "DEV");
    return [search?.results.map((r) => r.name), search?.hidden];
  };
  assert.equal(await searches.run({ customerName: "Acme", environmentName: "DEV" }), true);
  const page = seen.pages[0];
  await page.send({ type: "search", text: "return", newestFirst: false });
  assert.deepEqual(shown(), [["A", "B", "C"], 0]);

  await select("alpha");
  assert.deepEqual(shown(), [["A", "C"], 1]);
  assert.match(page.html(), /not selected/);
  assert.ok(!page.html().includes("Orders"));

  await select("alpha", "gamma");
  assert.deepEqual(shown(), [["A", "B", "C"], 0]);
  assert.ok(page.html().includes("Orders"));
});
