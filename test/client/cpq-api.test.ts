import { test } from "node:test";
import assert from "node:assert/strict";
import { adminMetaUrl, adminMetaValidateUrl, basicAuthHeader, commerceAttributesUrl, fetchAllPages } from "../../src/client/cpq-api.ts";

test("adminMetaUrl appends /rest/v19/adminMeta and trims trailing slashes", () => {
  assert.equal(adminMetaUrl("https://site.bigmachines.com"), "https://site.bigmachines.com/rest/v19/adminMeta");
  assert.equal(adminMetaUrl("https://site.bigmachines.com/"), "https://site.bigmachines.com/rest/v19/adminMeta");
  assert.equal(adminMetaUrl("https://site.bigmachines.com///"), "https://site.bigmachines.com/rest/v19/adminMeta");
});

test("adminMetaValidateUrl appends /rest/v19/adminMeta/actions/validate", () => {
  assert.equal(
    adminMetaValidateUrl("https://site.bigmachines.com/"),
    "https://site.bigmachines.com/rest/v19/adminMeta/actions/validate",
  );
});

test("basicAuthHeader encodes username:password as Base64", () => {
  assert.equal(basicAuthHeader("alice", "s3cr3t"), `Basic ${Buffer.from("alice:s3cr3t", "utf8").toString("base64")}`);
});

test("commerceAttributesUrl builds the v19 attributes endpoint with pagination", () => {
  assert.equal(
    commerceAttributesUrl("https://site.bigmachines.com/", "oraclecpqo", "transaction", 0, 1000),
    "https://site.bigmachines.com/rest/v19/commerceProcesses/oraclecpqo/documents/transaction/attributes?offset=0&limit=1000",
  );
  assert.equal(
    commerceAttributesUrl("https://site.bigmachines.com", "oraclecpqo", "transactionLine", 1000, 500),
    "https://site.bigmachines.com/rest/v19/commerceProcesses/oraclecpqo/documents/transactionLine/attributes?offset=1000&limit=500",
  );
});

test("fetchAllPages loops until hasMore is false and concatenates items", async () => {
  const offsets: number[] = [];
  const items = await fetchAllPages(async (offset, limit) => {
    offsets.push(offset);
    if (offset === 0) return { items: [{ variableName: "a" }, { variableName: "b" }], hasMore: true, count: 2, limit };
    return { items: [{ variableName: "c" }], hasMore: false, count: 1, limit };
  }, 2);
  assert.deepEqual(offsets, [0, 2]);
  assert.deepEqual(items, [{ variableName: "a" }, { variableName: "b" }, { variableName: "c" }]);
});
