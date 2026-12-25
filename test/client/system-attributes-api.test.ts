// GET /commerceProcessSetups/systemAttributes.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fetchSystemAttributes, systemAttributesUrl } from "../../src/client/cpq-api.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = { url: "https://site.example.com", username: "user" };

function answer(...bodies: unknown[]): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(bodies[urls.length - 1]), { status: 200 });
  }) as typeof fetch;
  return urls;
}

test("the URL has no process or document, and follows the platform", () => {
  assert.equal(systemAttributesUrl({ url: "https://site.example.com/" }), "https://site.example.com/rest/v19/commerceProcessSetups/systemAttributes");
  assert.equal(systemAttributesUrl({ url: "https://site.example.com", platform: "fusion" }), "https://site.example.com/cpq/rest/v19/commerceProcessSetups/systemAttributes");
});

test("a plain array takes one request without paging parameters", async () => {
  const urls = answer([{ variableName: "_system_date" }]);
  assert.equal((await fetchSystemAttributes(env, "x")).length, 1);
  assert.deepEqual(urls, [systemAttributesUrl({ url: env.url })]);
});

test("an items page is followed only while the server says there is more", async () => {
  const urls = answer({ items: [{ variableName: "a" }], hasMore: true }, { items: [{ variableName: "b" }], hasMore: false });
  assert.equal((await fetchSystemAttributes(env, "x")).length, 2);
  assert.match(urls[1], /\?offset=1$/);
});

test("an unknown response is an error, so saved files are not replaced", async () => {
  answer({ message: "nope" });
  await assert.rejects(fetchSystemAttributes(env, "x"), /Unexpected response/);
});
