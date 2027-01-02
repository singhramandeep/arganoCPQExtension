// cpqRequest and the JSON helpers: https only (B7), time limits (B10) and a size cap on JSON bodies (B10).
// fetch is replaced with a local stub, so these tests make no network calls.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { cancelTask, cpqRequest, deleteTasks, fetchDataTableRowCount, postAdminMetaAction, readBoundedJson, startCommerceOperation } from "../../src/client/cpq-api.ts";
import { CPQ_CALLS, isAllowedIn, isWriteCall } from "../../src/shared/cpq-calls.ts";
import type { CpqCall } from "../../src/shared/cpq-calls.ts";

const target = { call: "fetchDataTables", env: { url: "https://acme.example.com" } } as const;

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
  await assert.rejects(cpqRequest(target, "http://acme.example.com/rest/v19/datatables", { method: "GET" }, 1000, async () => null), /must use https/);
  assert.equal(called, false);
});

test("a server that does not answer in time gives a clear timeout message", async () => {
  globalThis.fetch = hangingFetch();
  await assert.rejects(cpqRequest(target, "https://acme.example.com/x", { method: "GET" }, 30, async () => null), /did not answer within 0 seconds: https:\/\/acme\.example\.com\/x/);
});

test("pressing Cancel still reports a cancellation, not a timeout", async () => {
  globalThis.fetch = hangingFetch();
  const controller = new AbortController();
  const pending = cpqRequest(target, "https://acme.example.com/x", { method: "GET", signal: controller.signal }, 60_000, async () => null);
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

test("a read-only environment gets no write, and no login token is asked for it", async () => {
  const sent: string[] = [];
  globalThis.fetch = (async (url: string) => {
    sent.push(String(url));
    return new Response("{}");
  }) as unknown as typeof fetch;
  const standalone = { url: "https://acme.example.com", username: "u", mode: "read-only" } as const;
  const fusion = { ...standalone, platform: "fusion", oauthTokenUrl: "https://login.example.com/token", oauthClientId: "id", oauthScope: "scope" } as const;
  for (const env of [standalone, fusion]) {
    for (const action of ["forceSave", "deploy", "forceDeploy"] as const) {
      await assert.rejects(postAdminMetaAction(action, env, "secret", new Uint8Array()), { name: "ReadOnlyEnvironmentError" });
    }
    await assert.rejects(cancelTask(env, "secret", 1), { name: "ReadOnlyEnvironmentError" });
    await assert.rejects(deleteTasks(env, "secret", [1]), { name: "ReadOnlyEnvironmentError" });
    await assert.rejects(startCommerceOperation(env, "secret", "oraclecpqo", "deploy"), { name: "ReadOnlyEnvironmentError" });
  }
  assert.deepEqual(sent, []);
  await postAdminMetaAction("validate", standalone, "secret", new Uint8Array());
  await postAdminMetaAction("forceSave", { ...standalone, mode: "read-write" }, "secret", new Uint8Array());
  assert.equal(sent.length, 2);
});

test("only the calls that change a site are refused when it is read-only", () => {
  const calls = Object.keys(CPQ_CALLS) as CpqCall[];
  const refused = calls.filter((call) => !isAllowedIn({ mode: "read-only" }, call));
  assert.deepEqual(refused.sort(), ["cancelTask", "createUser", "deleteTasks", "deploy", "forceDeploy", "forceSave", "patchGroupUsers", "patchUser", "putUserAccessPermissions", "startCommerceOperation"]);
  assert.deepEqual(refused.sort(), calls.filter(isWriteCall).sort());
  assert.equal(calls.every((call) => isAllowedIn({}, call) && isAllowedIn({ mode: "read-write" }, call)), true);
});
