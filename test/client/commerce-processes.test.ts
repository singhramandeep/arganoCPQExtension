// The commerce process list and document names from CPQ, and the rows built from them.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fetchCommerceProcesses, fetchProcessDocuments } from "../../src/client/cpq-api.ts";
import { applyProcessSelection, validateProcessRows } from "../../src/shared/commerce-process-options.ts";
import type { CommerceProcessConfig } from "../../src/shared/environments.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const env = { url: "https://site.example.com", username: "user" };

function answer(body: unknown, status = 200): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return urls;
}

// The shape of Oracle's documented example, with a COMMERCE category.
const RESOURCES = {
  items: [
    { name: "Util Library", category: "UTIL_LIBRARY", children: [{ name: "", variableName: "template_1", resourceType: "library" }] },
    { name: "Commerce", category: "COMMERCE", children: [{ name: "Test", variableName: "test" }, { name: "Oracle Quote", variableName: "oraclecpqo" }, { name: "No variable name" }] },
  ],
};

test("only the COMMERCE category is listed, from one request", async () => {
  const urls = answer(RESOURCES);
  assert.deepEqual(await fetchCommerceProcesses(env, "x"), [{ variableName: "oraclecpqo", name: "Oracle Quote" }, { variableName: "test", name: "Test" }]);
  assert.deepEqual(urls, ["https://site.example.com/rest/v19/migrationResources"]);
});

test("the process name is escaped in the documents URL", async () => {
  const urls = answer({ items: [] });
  await fetchProcessDocuments(env, "x", "a b");
  assert.deepEqual(urls, ["https://site.example.com/rest/v19/commerceProcesses/a%20b/documents"]);
});

test("an unexpected, empty or refused answer is an error the page can show", async () => {
  answer({ message: "no" });
  await assert.rejects(fetchCommerceProcesses(env, "x"), /Unexpected response/);
  answer({ items: [RESOURCES.items[0]] });
  await assert.rejects(fetchCommerceProcesses(env, "x"), /no commerce processes/);
  answer({}, 403);
  await assert.rejects(fetchCommerceProcesses(env, "x"), /HTTP 403/);
});

test("document names come from the main document and the sub-document", async () => {
  answer({
    items: [
      { variableName: "line", type: { lookupCode: "1", displayValue: "Sub Document" } },
      { variableName: "quote", type: { lookupCode: "0", displayValue: "Main Document" } },
    ],
  });
  assert.deepEqual(await fetchProcessDocuments(env, "x", "test"), { main: "quote", sub: "line" });
  answer({ items: "?" });
  assert.deepEqual(await fetchProcessDocuments(env, "x", "test"), {});
});

const row = (processVarName: string, isDefault = false): CommerceProcessConfig => ({ processVarName, transactionVarName: "edited", transactionLineVarName: "editedLine", label: "Mine", isDefault });

test("Apply keeps edited rows, fills new ones from CPQ and drops unticked ones", () => {
  const options = [{ variableName: "test", name: "Test" }];
  const documents = new Map([["test", { main: "quote", sub: "line" }]]);
  assert.deepEqual(applyProcessSelection([row("oraclecpqo", true), row("old")], ["oraclecpqo", "test", "other"], options, documents), [
    row("oraclecpqo", true),
    { processVarName: "test", transactionVarName: "quote", transactionLineVarName: "line", label: "Test", isDefault: false },
    { processVarName: "other", transactionVarName: "transaction", transactionLineVarName: "transactionLine", label: "other", isDefault: false },
  ]);
  assert.equal(applyProcessSelection([row("oraclecpqo", true), row("old")], ["old"], [], new Map())[0].isDefault, true, "another row becomes the default");
});

test("rows are checked before they are saved", () => {
  assert.deepEqual(validateProcessRows([row("oraclecpqo", true)]), { processes: [row("oraclecpqo", true)] });
  const error = (rows: unknown): string => {
    const result = validateProcessRows(rows);
    return "error" in result ? result.error : "";
  };
  assert.match(error([]), /at least one/);
  assert.match(error([{ ...row("a"), transactionVarName: " " }]), /main document/);
  assert.match(error([{ ...row("a"), transactionLineVarName: "x-y" }]), /sub-document/);
  assert.match(error([row("a"), row("A")]), /twice/);
  assert.match(error([row("../x")]), /not a valid/);
  assert.match(error([null]), /not a valid/);
});
