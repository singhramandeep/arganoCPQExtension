import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  adminMetaActionUrl,
  adminMetaUrl,
  clearOAuthTokenCache,
  commerceAttributesUrl,
  cpqAuthHeader,
  dataTableExportUrl,
  dataTableRowCountUrl,
  dataTablesUrl,
  downloadAdminMeta,
  fetchOAuthBearerToken,
  startCommerceOperation,
} from "../../src/client/cpq-api.ts";

test("Fusion CPQ URL builders prepend /cpq before /rest/v19", () => {
  const base = "https://pod.fa.ocs.oraclecloud.com";
  assert.equal(adminMetaUrl({ url: base, platform: "fusion" }), `${base}/cpq/rest/v19/adminMeta`);
  assert.equal(adminMetaActionUrl({ url: base, platform: "fusion" }, "validate"), `${base}/cpq/rest/v19/adminMeta/actions/validate`);
  assert.equal(commerceAttributesUrl({ url: base, platform: "fusion" }, "oraclecpqo", "transaction", 0, 100), `${base}/cpq/rest/v19/commerceProcesses/oraclecpqo/documents/transaction/attributes?offset=0&limit=100`);
  assert.equal(dataTablesUrl({ url: base, platform: "fusion" }, 0, 100), `${base}/cpq/rest/v19/datatables?offset=0&limit=100`);
  assert.equal(dataTableRowCountUrl({ url: base, platform: "fusion" }, "Pricing"), `${base}/cpq/rest/v19/adminCustomPricing?limit=1&totalResults=true`);
  assert.equal(dataTableExportUrl({ url: base, platform: "fusion" }), `${base}/cpq/rest/v19/datatables/actions/export`);
});

test("fetchOAuthBearerToken caches tokens in memory and refreshes once on HTTP 401", async () => {
  clearOAuthTokenCache();
  let tokenCalls = 0;
  let adminCalls = 0;
  const server = createServer((req, res) => {
    if (req.url === "/oauth2/v1/token" && req.method === "POST") {
      tokenCalls++;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ access_token: `tok-${tokenCalls}`, expires_in: 3600 }));
      return;
    }
    if (req.url === "/cpq/rest/v19/adminMeta") {
      adminCalls++;
      if (adminCalls === 1) {
        res.writeHead(401, { "Content-Type": "text/plain" });
        res.end("expired");
        return;
      }
      assert.equal(req.headers.authorization, "Bearer tok-2");
      res.writeHead(200, { "Content-Type": "application/zip" });
      res.end(Buffer.from("PK\x05\x06"));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const env = {
    url: baseUrl,
    username: "",
    platform: "fusion" as const,
    oauthTokenUrl: `${baseUrl}/oauth2/v1/token`,
    oauthClientId: "cid",
    oauthScope: "urn:opc:resource:fusion:pod:cpq/",
  };

  try {
    const t1 = await fetchOAuthBearerToken(env, "csec");
    const t2 = await fetchOAuthBearerToken(env, "csec");
    assert.equal(t1, "tok-1");
    assert.equal(t2, "tok-1");
    assert.equal(tokenCalls, 1);

    const header = await cpqAuthHeader(env, "csec");
    assert.equal(header, "Bearer tok-1");
    assert.equal(tokenCalls, 1);

    const bytes = await downloadAdminMeta(env, "csec");
    assert.equal(bytes.length, 4);
    assert.equal(adminCalls, 2);
    assert.equal(tokenCalls, 2);
  } finally {
    server.close();
    clearOAuthTokenCache();
  }
});

test("a commerce operation is sent only once on Fusion, with a new token, also when it is refused", async () => {
  clearOAuthTokenCache();
  const sent: string[] = [];
  let tokens = 0;
  const server = createServer((req, res) => {
    req.resume();
    if (req.url === "/token") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ access_token: `tok-${++tokens}`, expires_in: 3600 }));
      return;
    }
    sent.push(`${req.method} ${req.url} ${req.headers.authorization}`);
    res.writeHead(401).end("expired");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const env = { url, username: "", platform: "fusion" as const, oauthTokenUrl: `${url}/token`, oauthClientId: "id", oauthScope: "scope" };
    await fetchOAuthBearerToken(env, "secret");
    await assert.rejects(startCommerceOperation(env, "secret", "alpha", "DEPLOY_PROCESS"), /HTTP 401/);
    assert.deepEqual(sent, ["POST /cpq/rest/v19/commerceProcessSetups/alpha/deploymentCenter/actions Bearer tok-2"]);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
