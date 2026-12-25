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
  assert.deepEqual(await fetchCommerceProcesses(env, "x"), { restVersion: 19, processes: [{ variableName: "oraclecpqo", name: "Oracle Quote" }, { variableName: "test", name: "Test" }] });
  assert.deepEqual(urls, ["https://site.example.com/rest/v19/migrationResources"], "a site with v19 gets no extra request");
});

/** Answers per REST version; a version that is not listed answers 404. */
function site(versions: Record<number, () => Response>): number[] {
  const tried: number[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const version = Number(/\/rest\/v(\d+)\//.exec(String(input))?.[1]);
    tried.push(version);
    return versions[version]?.() ?? new Response("Not Found", { status: 404 });
  }) as typeof fetch;
  return tried;
}

test("a site without v19 gets the newest older version, then a newer one", async () => {
  let tried = site({ 17: () => Response.json(RESOURCES), 16: () => Response.json(RESOURCES), 22: () => Response.json(RESOURCES) });
  assert.equal((await fetchCommerceProcesses(env, "x")).restVersion, 17);
  assert.deepEqual(tried, [19, 18, 17]);
  tried = site({ 21: () => Response.json(RESOURCES) });
  assert.equal((await fetchCommerceProcesses(env, "x")).restVersion, 21);
  assert.deepEqual(tried, [19, 18, 17, 16, 15, 14, 20, 21]);
});

test("the version in the settings does not keep the search from v19", async () => {
  const tried = site({ 19: () => Response.json(RESOURCES), 17: () => Response.json(RESOURCES) });
  assert.equal((await fetchCommerceProcesses({ ...env, restVersion: 17 }, "x")).restVersion, 19);
  assert.deepEqual(tried, [19]);
});

test("a web page or another JSON answer is not a working version", async () => {
  site({ 19: () => new Response("<html>Log in</html>"), 18: () => Response.json({ message: "no" }), 17: () => new Response("", { status: 500 }), 16: () => Response.json(RESOURCES) });
  assert.equal((await fetchCommerceProcesses(env, "x")).restVersion, 16);
});

test("a refused login, a site that is down and a cancelled search try no other version", async () => {
  for (const [status, message] of [[401, /login failed.*user name and password/], [403, /HTTP 403/], [503, /HTTP 503/], [429, /HTTP 429/]] as const) {
    const tried = site({ 19: () => new Response("", { status }) });
    await assert.rejects(fetchCommerceProcesses(env, "x"), message);
    assert.deepEqual(tried, [19], String(status));
  }
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(fetchCommerceProcesses(env, "x"), /fetch failed/);
  assert.equal(calls, 1);
});

test("when no version works, the message points to the platform and the URL", async () => {
  const tried = site({});
  await assert.rejects(fetchCommerceProcesses(env, "x"), /No REST version from v14 to v24 works on https:\/\/site\.example\.com\. Check the platform and the URL/);
  assert.equal(tried.length, 11);
});

test("the process name is escaped in the documents URL", async () => {
  const urls = answer({ items: [] });
  await fetchProcessDocuments(env, "x", "a b");
  assert.deepEqual(urls, ["https://site.example.com/rest/v19/commerceProcesses/a%20b/documents"]);
});

test("a readable list without processes still proves the version", async () => {
  answer({ items: [RESOURCES.items[0]] });
  assert.deepEqual(await fetchCommerceProcesses(env, "x"), { restVersion: 19, processes: [] });
});

test("only a 404 answer mentions Refresh list", async () => {
  answer({}, 404);
  await assert.rejects(fetchProcessDocuments(env, "x", "test"), /HTTP 404.*use Refresh list in Manage Customer Environments/);
  answer({}, 500);
  await assert.rejects(fetchProcessDocuments(env, "x", "test"), (error: Error) => !error.message.includes("Refresh list"));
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
