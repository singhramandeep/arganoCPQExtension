// cpqRequest and the JSON helpers: https only (B7), time limits (B10) and a size cap on JSON bodies (B10).
// fetch is replaced with a local stub, so these tests make no network calls.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { cpqRequest, fetchDataTableRowCount, readBoundedJson } from "../../src/client/cpq-api.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A fetch that never answers until its signal aborts, like a server that hangs. */
function hangingFetch(): typeof fetch {
  return ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as typeof fetch;
}

test("a request to a plain http host is refused before anything is sent", async () => {
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return new Response("{}");
  }) as typeof fetch;
  await assert.rejects(cpqRequest("http://acme.example.com/rest/v19/datatables", { method: "GET" }, 1000, async () => null), /must use https/);
  assert.equal(called, false);
});

test("a server that does not answer in time gives a clear timeout message", async () => {
  globalThis.fetch = hangingFetch();
  await assert.rejects(cpqRequest("https://acme.example.com/x", { method: "GET" }, 30, async () => null), /did not answer within 0 seconds: https:\/\/acme\.example\.com\/x/);
});

test("pressing Cancel still reports a cancellation, not a timeout", async () => {
  globalThis.fetch = hangingFetch();
  const controller = new AbortController();
  const pending = cpqRequest("https://acme.example.com/x", { method: "GET", signal: controller.signal }, 60_000, async () => null);
  controller.abort();
  await assert.rejects(pending, (error: unknown) => !String(error).includes("did not answer"));
});

test("JSON bodies over the cap are refused", async () => {
  const big = new Response(JSON.stringify({ items: ["x".repeat(2000)] }));
  await assert.rejects(readBoundedJson(big, 1000), /exceeds maximum allowed size/);
  assert.deepEqual(await readBoundedJson(new Response('{"totalResults":3}'), 1000), { totalResults: 3 });
});

test("JSON helpers report HTTP errors with the URL", async () => {
  globalThis.fetch = (async () => new Response("nope", { status: 401, statusText: "Unauthorized" })) as typeof fetch;
  await assert.rejects(
    fetchDataTableRowCount({ url: "https://acme.example.com", username: "u" }, "p", "parts"),
    /HTTP 401 Unauthorized for https:\/\/acme\.example\.com\/rest\/v19\/adminCustomparts/,
  );
});

test("a normal JSON answer is parsed", async () => {
  globalThis.fetch = (async () => new Response('{"totalResults":42}')) as typeof fetch;
  assert.equal(await fetchDataTableRowCount({ url: "https://acme.example.com", username: "u" }, "p", "parts"), 42);
});
