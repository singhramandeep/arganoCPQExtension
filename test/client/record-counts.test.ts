// Fetch Data Tables with the number of records, and Reanalyze table. fetch is a local stub, so nothing calls CPQ.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { env, output, preselected, read, reset, script, seen, write } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { fetchDataTablesCommand } = await import("../../src/client/commands/fetch-data-tables.ts");
const { reanalyzeTable } = await import("../../src/client/commands/reanalyze-table.ts");
const { parseDataTablesJson } = await import("../../src/shared/data-tables.ts");
const { loadDataTableUsage } = await import("../../src/client/data-table-usage-store.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const column = (name: string, index: boolean) => ({ name, type: "String", description: "", key: false, index, order: 1 });
const realFetch = globalThis.fetch;
let requests: string[] = [];
let answer: (url: string) => unknown;

function serve(tables: Record<string, { count: number | null; columns: unknown[] }>): void {
  answer = (url) => {
    const counted = /adminCustom(\w+)\?/.exec(url)?.[1];
    if (counted !== undefined) return tables[counted].count === null ? null : { items: [{ secret: "a record" }], totalResults: tables[counted].count };
    const fields = /datatables\/(\w+)\/fields/.exec(url)?.[1];
    if (fields !== undefined) return { items: tables[fields].columns, hasMore: false };
    return { items: Object.keys(tables).map((name) => ({ name, folder: { variableName: "_default" } })), hasMore: false };
  };
}

beforeEach(() => {
  reset();
  requests = [];
  globalThis.fetch = (async (url: string) => {
    requests.push(String(url));
    const body = answer(String(url));
    return body === null ? new Response("no", { status: 500 }) : new Response(JSON.stringify(body));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const saved = () => parseDataTablesJson(read("metadata/dataTables.json"))?.tables ?? [];
const savedTable = (name: string) => saved().find((t) => t.name === name);

describe("Fetch Data Tables", () => {
  it("saves the number of records of every table with its date, and never the records", async () => {
    serve({ Rates: { count: 12, columns: [column("a", true)] }, Big: { count: 9000, columns: [] } });
    assert.equal(await fetchDataTablesCommand(service, output, preselected), true, seen.messages.join());
    assert.deepEqual(saved().map((t) => [t.name, t.rowCount]), [["Big", 9000], ["Rates", 12]]);
    assert.ok(saved().every((t) => !Number.isNaN(Date.parse(t.rowCountAt ?? ""))));
    const counts = requests.filter((r) => r.includes("adminCustom"));
    assert.equal(counts.length, 2);
    assert.ok(counts.every((r) => r.includes("limit=1&totalResults=true")), counts.join());
    assert.doesNotMatch(read("metadata/dataTables.json"), /a record/);
  });

  it("succeeds when a count fails: the earlier number and date stay, and the failure is logged", async () => {
    write("metadata/dataTables.json", JSON.stringify({ tables: [{ name: "Rates", rowCount: 7, rowCountAt: "2026-12-01T00:00:00Z", columns: [] }] }));
    serve({ Rates: { count: null, columns: [column("a", true)] }, Big: { count: 9000, columns: [] } });
    assert.equal(await fetchDataTablesCommand(service, output, preselected), true);
    assert.deepEqual([savedTable("Rates")?.rowCount, savedTable("Rates")?.rowCountAt], [7, "2026-12-01T00:00:00Z"]);
    assert.equal(savedTable("Rates")?.columns.length, 1, "the new columns are saved");
    assert.equal(savedTable("Big")?.rowCount, 9000);
    assert.ok(seen.logs.some((l) => /Rates/.test(l) && /500/.test(l)), seen.logs.join("\n"));
    assert.match(seen.messages.join(), /1 table could not be counted/);
  });

  it("asks for a few counts at a time", async () => {
    serve(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`T${i}`, { count: i, columns: [] }])));
    const plain = globalThis.fetch;
    let open = 0;
    let most = 0;
    globalThis.fetch = (async (url: string) => {
      open++;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 2));
      open--;
      return plain(url);
    }) as typeof fetch;
    await fetchDataTablesCommand(service, output, preselected);
    assert.ok(most > 1 && most <= 5, String(most));
  });

  it("keeps the columns and the counts so far when the user cancels while counting", async () => {
    serve(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`T${String(i).padStart(2, "0")}`, { count: i, columns: [column("a", true)] }])));
    const plain = answer;
    answer = (url) => {
      if (url.includes("adminCustomT05")) seen.cancel?.();
      return plain(url);
    };
    let cancels = 0;
    assert.equal(await fetchDataTablesCommand(service, output, preselected, { isPart: true, onCancel: () => cancels++ }), true);
    assert.equal(cancels, 1, "Run All Steps has to know");
    assert.equal(savedTable("T19")?.columns.length, 1);
    assert.equal(savedTable("T00")?.rowCount, 0);
    assert.equal(savedTable("T19")?.rowCount, undefined);
    assert.ok(requests.filter((r) => r.includes("adminCustom")).length < 20);
  });
});

describe("Reanalyze table", () => {
  const args = { customer: "Acme", environmentName: "DEV", envPath: env, tableName: "Rates" };
  const selected = () => service.findEnvironment("Acme", "DEV");
  const processes = () => service.selectedProcesses(`${env}/metadata/dataTables.json`);
  const usage = () => loadDataTableUsage(env, output, processes());

  beforeEach(() => {
    const old = (name: string) => ({ name, folder: "pricing", rowCount: 1, rowCountAt: "2026-12-01T00:00:00Z", columns: [column("old", false)] });
    write("metadata/dataTables.json", JSON.stringify({ fetchedAt: "2026-11-30T00:00:00Z", environment: "DEV", tables: [old("Rates"), old("Other")] }));
    write(script("alpha", "one_c"), 'r = bmql("SELECT a FROM Rates WHERE a = $x");');
    write(script("beta", "four_c"), 'r = bmql("SELECT a FROM Rates WHERE b = $x");');
  });

  it("reads the columns and indexes, then the number of records, then checks the queries", async () => {
    serve({ Rates: { count: 9000, columns: [column("a", true)] } });
    assert.deepEqual(await reanalyzeTable(output, args, { selected: selected(), password: "p", processes: processes() }), []);
    assert.deepEqual(requests.map((r) => (r.includes("fields") ? "columns" : "count")), ["columns", "count"]);
    const table = savedTable("Rates");
    assert.deepEqual([table?.columns.map((c) => [c.name, c.index]), table?.rowCount, table?.folder], [[["a", true]], 9000, "pricing"]);
    assert.deepEqual(usage()?.tables.Rates.scripts.map((s) => s.label), ["commerce.one_c (alpha)"]);
    assert.doesNotMatch(read("metadata/data-table-usage.json"), /four_c/, "scripts of an unselected process are not read");
  });

  it("leaves the metadata of other tables alone", async () => {
    serve({ Rates: { count: 9000, columns: [column("a", true)] } });
    const before = savedTable("Other");
    await reanalyzeTable(output, args, { selected: selected(), password: "p", processes: processes() });
    assert.deepEqual(savedTable("Other"), before);
  });

  it("still checks the scripts when CPQ cannot be reached, and names the parts that are old", async () => {
    answer = () => null;
    const old = await reanalyzeTable(output, args, { selected: selected(), password: "p", processes: processes() });
    assert.equal(old.length, 2);
    assert.match(old[0], /^Columns and indexes, from 2026-11-30: .*500/);
    assert.match(old[1], /^Number of records, from 2026-12-01: .*500/);
    assert.ok(usage() !== null);
    assert.equal(savedTable("Rates")?.rowCount, 1);
  });

  it("still checks the scripts without a password", async () => {
    const old = await reanalyzeTable(output, args, { selected: selected(), password: null, processes: processes() });
    assert.deepEqual(requests, []);
    assert.match(old[0], /no password/);
    assert.ok(usage() !== null);
  });

  it("does not replace the columns when CPQ returns none", async () => {
    serve({ Rates: { count: 3, columns: [] } });
    const old = await reanalyzeTable(output, args, { selected: selected(), password: "p", processes: processes() });
    assert.equal(old.length, 1);
    assert.equal(savedTable("Rates")?.columns.length, 1);
  });
});
