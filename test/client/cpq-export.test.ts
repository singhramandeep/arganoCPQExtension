// exportDataTableCsv: start, poll, find the file, download, unzip. fetch is a local stub, so no network calls are made.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { exportDataTableCsv } from "../../src/client/cpq-api.ts";
import { createZip } from "../../src/shared/zip.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ENV = { url: "https://cpq.example.com", username: "user" };
const csvZip = (): Uint8Array => createZip([{ path: "GadgetPrices.csv", data: new TextEncoder().encode("code,price\nA,1\n") }]);
const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

/** Routes by URL; records every URL that was requested so a test can see where credentials went. */
function stubCpq(routes: { status: string; files: unknown }): string[] {
  const requested: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    requested.push(url);
    if (init?.method === "POST") return json({ taskId: 7 });
    if (url.endsWith("/rest/v19/tasks/7")) return json({ status: routes.status, result: "disk full" });
    if (url.endsWith("/rest/v19/tasks/7/files")) return json(routes.files);
    return new Response(csvZip() as unknown as Blob);
  }) as typeof fetch;
  return requested;
}

test("a completed export is downloaded and its CSV returned", async () => {
  const requested = stubCpq({ status: "Completed", files: { items: [{ links: [{ href: "https://cpq.example.com/files/x.zip" }] }] } });
  assert.equal(await exportDataTableCsv(ENV, "pw", "GadgetPrices"), "code,price\nA,1\n");
  assert.ok(requested.includes("https://cpq.example.com/files/x.zip"));
});

test("without a file link the file is fetched from the task's files folder by name", async () => {
  const requested = stubCpq({ status: "Completed", files: { items: [{ name: "Gadget Prices.zip" }] } });
  await exportDataTableCsv(ENV, "pw", "GadgetPrices");
  assert.ok(requested.includes("https://cpq.example.com/rest/v19/tasks/7/files/Gadget%20Prices.zip"));
});

test("a failed export task reports the server's reason", async () => {
  stubCpq({ status: "Failed", files: {} });
  await assert.rejects(exportDataTableCsv(ENV, "pw", "GadgetPrices"), /task #7 Failed: disk full/);
});

test("a file link on another host is refused and the credentials are never sent there", async () => {
  const requested = stubCpq({ status: "Completed", files: { items: [{ links: [{ href: "https://evil.example.net/x.zip" }] }] } });
  await assert.rejects(exportDataTableCsv(ENV, "pw", "GadgetPrices"), /different host/);
  assert.equal(requested.some((u) => u.includes("evil.example.net")), false);
});
