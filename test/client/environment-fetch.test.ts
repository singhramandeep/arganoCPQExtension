// How a fetch ends, for every setup step that asks CPQ: what is saved, and what the user reads. fetch is a local stub.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createZip } from "../../src/shared/zip.ts";
import { env, output, preselected, read, reset, seen, write } from "../helpers/vscode-stub.ts";
import { newVersions } from "../helpers/versions.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { chooseEnvironment } = await import("../../src/client/choose-environment.ts");
const { onDidFetch, runFetch } = await import("../../src/client/environment-fetch.ts");
const { downloadEnvironmentCode } = await import("../../src/client/commands/download.ts");
const { getAllCodeCommand } = await import("../../src/client/commands/get-all-code.ts");
const { fetchCommerceAttributesCommand, fetchCommerceAttributeDetailsCommand } = await import("../../src/client/commands/fetch-attributes.ts");
const { fetchConfigAttributesCommand } = await import("../../src/client/commands/fetch-config-attributes.ts");
const { fetchDataTablesCommand } = await import("../../src/client/commands/fetch-data-tables.ts");
const { fetchSystemAttributesCommand } = await import("../../src/client/commands/fetch-system-attributes.ts");
type Run = import("../../src/client/environment-fetch.ts").FetchRun;

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const realFetch = globalThis.fetch;
const SYSTEM = JSON.stringify({ systemAttributes: [{ variableName: "_flag", label: "", description: "", type: null }] });
const attributes = (process: string) =>
  JSON.stringify({ processVarName: process, transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [{ variableName: "status_c", label: "Status", type: "Menu" }], transactionLine: [] });
const last = (): string => seen.messages.at(-1) ?? "";
const fetchWith = async (work: (run: Run) => Promise<string | null>, options?: object): Promise<boolean> => {
  const selected = await chooseEnvironment(service, output, preselected);
  assert.ok(selected !== null);
  return runFetch({ step: "fetchDataTables", service, output, selected, options: options as never }, work);
};
let changed: string[] = [];
onDidFetch(({ step }) => void changed.push(step));

beforeEach(() => {
  reset();
  changed = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const STEPS: [string, () => Promise<boolean>][] = [
  ["Download Code", () => downloadEnvironmentCode(service, output, { versions: { mark: () => 0 } } as never, preselected)],
  ["Get All Code", () => getAllCodeCommand(service, output, preselected)],
  ["Fetch System Attributes", () => fetchSystemAttributesCommand(service, output, preselected)],
  ["Fetch Commerce Attributes", () => fetchCommerceAttributesCommand(service, output, preselected)],
  ["Fetch Commerce Attribute Details", () => fetchCommerceAttributeDetailsCommand(service, output, preselected)],
  ["Get Configuration Attributes", () => fetchConfigAttributesCommand(service, output, preselected)],
  ["Fetch Data Tables", () => fetchDataTablesCommand(service, output, preselected)],
];
for (const [name, start] of STEPS) {
  test(`${name}: a cancel is not an error and changes nothing`, async () => {
    write("metadata/system-attributes.json", SYSTEM);
    write("metadata/alpha/attributes.json", attributes("alpha"));
    globalThis.fetch = (async () => {
      seen.cancel?.();
      throw new DOMException("This operation was aborted", "AbortError");
    }) as typeof fetch;
    assert.equal(await start(), false);
    assert.equal(last(), `${name} was cancelled. No files were changed.`);
    assert.equal(read("metadata/alpha/attributes.json"), attributes("alpha"));
    assert.deepEqual(changed, []);
  });
}

test("Commerce Attributes: a failure at the second process does not leave the first one changed", async () => {
  write("metadata/system-attributes.json", SYSTEM);
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes("gamma")) return new Response("no", { status: 500 });
    return new Response(JSON.stringify({ items: [{ variableName: "status_t", label: "Status" }], hasMore: false }));
  }) as typeof fetch;
  assert.equal(await fetchCommerceAttributesCommand(service, output, preselected), false);
  assert.match(last(), /^Fetch Commerce Attributes failed: .+\. No files were changed\.$/);
  assert.ok(!existsSync(join(env, "metadata/alpha/attributes.json")));
});

test("Attribute Details: a cancel keeps the finished processes and names them", async () => {
  write("metadata/system-attributes.json", SYSTEM);
  write("metadata/alpha/attributes.json", attributes("alpha"));
  write("metadata/gamma/attributes.json", attributes("gamma"));
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes("gamma")) {
      seen.cancel?.();
      throw new DOMException("This operation was aborted", "AbortError");
    }
    return new Response(JSON.stringify({ menuItems: { items: [{ displayText: "Open", value: "open" }] }, items: [{ displayText: "Open", value: "open" }] }));
  }) as typeof fetch;
  assert.equal(await fetchCommerceAttributeDetailsCommand(service, output, preselected), false);
  assert.match(last(), /^Fetch Commerce Attribute Details was cancelled\. Saved before that: .*alpha.*\.$/);
  assert.doesNotMatch(last(), /gamma/);
  assert.notEqual(read("metadata/alpha/attributes.json"), attributes("alpha"));
  assert.equal(read("metadata/gamma/attributes.json"), attributes("gamma"));
  assert.deepEqual(changed, ["fetchAttributeDetails"]);
});

test("a fetch that fails while it saves says that it has to run again", async () => {
  const ok = await fetchWith((run) =>
    run.save("Saving...", async () => {
      throw new Error("The disk is full");
    }),
  );
  assert.equal(ok, false);
  assert.equal(last(), "Fetch Data Tables failed: The disk is full. Not everything is saved, so run it again.");
  assert.deepEqual(changed, ["fetchDataTables"], "the pages have to show what is there now");
});

test("a cancel after the last answer still saves nothing, and Run All Steps hears of it", async () => {
  let cancels = 0;
  let saved = false;
  const ok = await fetchWith(
    async (run) => {
      await run.ask("Asking...", async () => void seen.cancel?.());
      saved = true;
      return "done";
    },
    { isPart: true, onCancel: () => cancels++ },
  );
  assert.deepEqual([ok, saved, cancels, last()], [false, false, 1, "Fetch Data Tables was cancelled. No files were changed."]);
});

test("a cancel of an extra part keeps the rest", async () => {
  const ok = await fetchWith(async (run) => {
    const tables = await run.ask("Asking...", async () => "tables");
    const isStopped = await run.askExtra("Counting...", async ({ signal }) => {
      seen.cancel?.();
      return signal.aborted;
    });
    await run.save("Saving...", async () => undefined);
    return `${tables} ${isStopped}`;
  });
  assert.deepEqual([ok, last(), changed], [true, "tables true", ["fetchDataTables"]]);
});

test("work that ends at a question of its own shows no message of a fetch", async () => {
  assert.equal(await fetchWith(async () => null), false);
  assert.deepEqual([seen.messages, changed], [[], []]);
});

test("an open data table page shows what a new fetch brought, and says when its table is gone", async () => {
  const { openDataTableCommand, refreshDataTablePages } = await import("../../src/client/commands/open-data-table.ts");
  const tables = (...names: string[]) => JSON.stringify({ fetchedAt: "2026-12-01T00:00:00.000Z", environment: "DEV", tables: names.map((name) => ({ name, description: `${name} of today`, isLive: true, folder: null, columns: [] })) });
  write("metadata/dataTables.json", tables("Rates").replace("Rates of today", "Rates of yesterday"));
  await openDataTableCommand(service, output, { customer: "Acme", environmentName: "DEV", envPath: env, tableName: "Rates" } as never);
  const page = seen.pages[0];
  assert.match(page.html(), /Rates of yesterday/);
  write("metadata/dataTables.json", tables("Rates"));
  refreshDataTablePages(join(env, "..", "TEST"), true);
  assert.match(page.html(), /Rates of yesterday/, "a fetch of another environment changes nothing here");
  refreshDataTablePages(env, true);
  assert.match(page.html(), /Rates of today/);
  assert.doesNotMatch(page.html(), /not in the last fetch/);
  write("metadata/dataTables.json", tables("Other"));
  refreshDataTablePages(env, true);
  assert.match(page.html(), /not in the last fetch/);
  write("metadata/dataTables.json", "<<<<<<< HEAD");
  refreshDataTablePages(env, true);
  assert.doesNotMatch(page.html(), /not in the last fetch/, "a damaged file says nothing about one table");
});

test("a data table page forgets which parts were old after the tables are fetched, not after a download of code", async () => {
  const { openDataTableCommand, refreshDataTablePages } = await import("../../src/client/commands/open-data-table.ts");
  write("metadata/dataTables.json", JSON.stringify({ fetchedAt: "2026-12-01T00:00:00.000Z", environment: "DEV", tables: [{ name: "Rates", description: "", isLive: true, folder: null, columns: [] }] }));
  globalThis.fetch = (async () => new Response("no", { status: 500 })) as typeof fetch;
  await openDataTableCommand(service, output, { customer: "Acme", environmentName: "DEV", envPath: env, tableName: "Rates" } as never);
  const page = seen.pages[0];
  await page.send({ type: "reanalyze" });
  assert.match(page.html(), /These parts are old/);
  refreshDataTablePages(env, false);
  assert.match(page.html(), /These parts are old/);
  refreshDataTablePages(env, true);
  assert.doesNotMatch(page.html(), /These parts are old/);
});

test("Download Code: an answer that is not a complete zip changes no files", async () => {
  globalThis.fetch = (async () => new Response("<html>Log in</html>")) as typeof fetch;
  assert.equal(await downloadEnvironmentCode(service, output, { versions: newVersions() } as never, preselected), false);
  assert.match(last(), /^Download Code failed: .+ No files were changed\.$/);
  assert.deepEqual(changed, []);
});

test("Download Code: a script that cannot be written makes the step fail, and the others are saved", async () => {
  const [good, bad] = ["good", "bad"].map((name) => `developerTools/library/${name}/${name}.bml`);
  const zip = createZip([good, bad].map((path) => ({ path, data: new TextEncoder().encode("return 1;\n") })));
  mkdirSync(join(env, bad), { recursive: true });
  globalThis.fetch = (async () => new Response(zip as never)) as typeof fetch;
  assert.equal(await downloadEnvironmentCode(service, output, { versions: newVersions(), tracker: { scriptsFromCpq: () => [], isKnownOnCpq: () => undefined, recordDownloadedBatch: () => undefined } } as never, preselected), false);
  assert.match(last(), /^Download Code failed: .*Could not write 1 script.* Not everything is saved, so run it again\.$/);
  assert.equal(read(good), "return 1;\n");
});

test("a fetch that fails while it saves a later part names the parts that are saved", async () => {
  const ok = await fetchWith(async (run) => {
    await run.savePart("alpha", async () => undefined);
    await run.savePart("gamma", async () => {
      throw new Error("The disk is full");
    });
    return "done";
  });
  assert.deepEqual([ok, last()], [false, "Fetch Data Tables failed: The disk is full. Saved before that: alpha. Not everything is saved, so run it again."]);
});

test("a fetch that saves everything at once and fails has changed no files, and no page is drawn again", async () => {
  const ok = await fetchWith((run) =>
    run.saveWhole("the tables", async () => {
      throw new Error("The disk is full");
    }),
  );
  assert.deepEqual([ok, last(), changed], [false, "Fetch Data Tables failed: The disk is full. No files were changed.", []]);
  const saved = await fetchWith(async (run) => {
    await run.saveWhole("the tables", async () => undefined);
    return "done";
  });
  assert.deepEqual([saved, last(), changed], [true, "done", ["fetchDataTables"]]);
});
