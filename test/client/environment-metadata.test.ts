// The saved metadata of an environment: one meaning of "damaged", and no change that is lost.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { env, output, preselected, read, reset, script, seen, write } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { savedAttributes, savedSystemAttributes, savedTables, updateSavedTables } = await import("../../src/client/environment-metadata.ts");
const { loadKnownCommerceAttributes } = await import("../../src/client/meta-context.ts");
const { classifyForEnvironment } = await import("../../src/client/commands/move-library.ts");
const { generateDataTablesReportCommand } = await import("../../src/client/commands/data-tables-report.ts");
const { WorkspaceIndex } = await import("../../src/shared/workspace-index.ts");
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const realFetch = globalThis.fetch;

const attribute = { variableName: "listPrice", label: "Price", description: "", type: "Float" };
const GOOD = JSON.stringify({ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attribute], transactionLine: [] });
/** Has the two lists, but not the names that every version of the extension wrote. */
const DAMAGED = JSON.stringify({ processVarName: "alpha", transaction: [attribute], transactionLine: [] });
const table = (name: string, more: object = {}) => ({ name, description: "", isLive: true, folder: null, columns: [], ...more });
const tablesFile = (...tables: object[]) => JSON.stringify({ fetchedAt: "2026-12-01T00:00:00.000Z", environment: "DEV", tables });

beforeEach(reset);
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a damaged attributes.json counts as not available for every reader", async () => {
  const code = write(script("alpha", "total"), "return listPrice;");
  const path = write("metadata/alpha/attributes.json", GOOD);
  const index = new WorkspaceIndex();
  const known = (text: string): boolean => {
    index.upsertFile(path, text);
    return index.allAttributeFiles().length > 0;
  };
  assert.equal(savedAttributes(env, "alpha", output).status, "ok");
  assert.notEqual(await loadKnownCommerceAttributes(code, "alpha", output), undefined);
  assert.deepEqual(classifyForEnvironment(env, "x = listPrice;", output, null).matchedAttributes, ["listPrice"]);
  assert.ok(known(GOOD));

  write("metadata/alpha/attributes.json", DAMAGED);
  assert.equal(savedAttributes(env, "alpha", output).status, "invalid");
  assert.equal(await loadKnownCommerceAttributes(code, "alpha", output), undefined);
  assert.deepEqual(classifyForEnvironment(env, "x = listPrice;", output, null).matchedAttributes, []);
  assert.ok(!known(DAMAGED));
});

test("missing and damaged are not the same", () => {
  assert.equal(savedTables(env, output).status, "missing");
  assert.equal(savedAttributes(env, "alpha", output).status, "missing");
  assert.equal(savedSystemAttributes(env, output), null);
  write("metadata/dataTables.json", "{");
  assert.equal(savedTables(env, output).status, "invalid");
});

test("changes that start at the same time are all kept", async () => {
  write("metadata/dataTables.json", tablesFile(table("Rates")));
  await Promise.all(
    ["A", "B", "C"].map((name) => updateSavedTables(env, output, (file) => (file === null ? null : { ...file, tables: [...file.tables, { ...table(name), columns: [] } as never] }))),
  );
  const saved = savedTables(env, output);
  assert.deepEqual(saved.status === "ok" && saved.file.tables.map((t) => t.name), ["Rates", "A", "B", "C"]);
});

test("a change that fails does not stop the next one", async () => {
  write("metadata/dataTables.json", tablesFile(table("Rates")));
  await assert.rejects(updateSavedTables(env, output, () => { throw new Error("no"); }), /no/);
  await updateSavedTables(env, output, (file) => file && { ...file, environment: "changed" });
  assert.match(read("metadata/dataTables.json"), /changed/);
});

test("the report keeps the tables of a fetch that finished while it counted records", async () => {
  write("metadata/dataTables.json", tablesFile(table("Old"), table("Rates")));
  seen.pick = "Fetch live row counts for all tables";
  globalThis.fetch = (async () => {
    // Fetch Data Tables finishes now: Old was deleted on CPQ and New was added.
    write("metadata/dataTables.json", tablesFile(table("New", { rowCount: 3, rowCountAt: "2026-12-02T00:00:00.000Z" }), table("Rates")));
    return new Response(JSON.stringify({ items: [], totalResults: 12 }));
  }) as typeof fetch;
  await generateDataTablesReportCommand(service, output, preselected);
  const saved = savedTables(env, output);
  assert.deepEqual(saved.status === "ok" && saved.file.tables.map((t) => [t.name, t.rowCount]), [["New", 3], ["Rates", 12]]);
  const report = read("metadata/data-tables-report.md");
  assert.match(report, /New/);
  assert.doesNotMatch(report, /\bOld\b/);
});
