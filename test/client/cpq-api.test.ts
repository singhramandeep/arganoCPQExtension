import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adminMetaActionUrl,
  adminMetaUrl,
  adminMetaValidateUrl,
  basicAuthHeader,
  commerceAttributeMenuItemsUrl,
  commerceAttributesUrl,
  dataTableFieldsUrl,
  dataTableRowCountUrl,
  dataTablesUrl,
  fetchAllPages,
  parseDataTableRowCount,
  scriptSearchUrl,
} from "../../src/client/cpq-api.ts";

test("adminMetaActionUrl builds validate, forceSave and forceDeploy endpoints under /rest/v19/adminMeta/actions", () => {
  assert.equal(adminMetaActionUrl({ url: "https://site.bigmachines.com/" }, "validate"), "https://site.bigmachines.com/rest/v19/adminMeta/actions/validate");
  assert.equal(adminMetaActionUrl({ url: "https://site.bigmachines.com" }, "forceSave"), "https://site.bigmachines.com/rest/v19/adminMeta/actions/forceSave");
  assert.equal(adminMetaActionUrl({ url: "https://site.bigmachines.com//" }, "forceDeploy"), "https://site.bigmachines.com/rest/v19/adminMeta/actions/forceDeploy");
  assert.equal(adminMetaActionUrl({ url: "https://site.bigmachines.com" }, "validate"), adminMetaValidateUrl({ url: "https://site.bigmachines.com" }));
});

test("adminMetaUrl appends /rest/v19/adminMeta and trims trailing slashes", () => {
  assert.equal(adminMetaUrl({ url: "https://site.bigmachines.com" }), "https://site.bigmachines.com/rest/v19/adminMeta");
  assert.equal(adminMetaUrl({ url: "https://site.bigmachines.com/" }), "https://site.bigmachines.com/rest/v19/adminMeta");
  assert.equal(adminMetaUrl({ url: "https://site.bigmachines.com///" }), "https://site.bigmachines.com/rest/v19/adminMeta");
});

test("adminMetaValidateUrl appends /rest/v19/adminMeta/actions/validate", () => {
  assert.equal(
    adminMetaValidateUrl({ url: "https://site.bigmachines.com/" }),
    "https://site.bigmachines.com/rest/v19/adminMeta/actions/validate",
  );
});

test("basicAuthHeader encodes username:password as Base64", () => {
  assert.equal(basicAuthHeader("alice", "s3cr3t"), `Basic ${Buffer.from("alice:s3cr3t", "utf8").toString("base64")}`);
});

test("scriptSearchUrl writes the option and the order as in Oracle's example, and quotes the text", () => {
  const url = new URL(scriptSearchUrl({ url: "https://site.bigmachines.com/" }, { text: "it's \\n", ignoreCase: true, newestFirst: true }, 0, 200));
  assert.equal(url.searchParams.get("q"), "{'scriptText':{$contains:'it\\'s \\\\n', $options:\"I\"}}");
  assert.equal(url.searchParams.get("orderby"), "dateAdded:DESC,dateModified");
});

test("scriptSearchUrl searches page by page, with the REST version of the site", () => {
  const url = new URL(scriptSearchUrl({ url: "https://site.bigmachines.com/" }, { text: " " }, 200, 200));
  assert.equal(url.searchParams.get("orderby"), "dateAdded,dateModified");
  assert.equal(url.pathname, "/rest/v19/bml/scripts");
  assert.equal(url.searchParams.get("q"), "{'scriptText':{$contains:' '}}");
  assert.equal(url.searchParams.get("offset"), "200");
  assert.equal(url.searchParams.get("limit"), "200");
});

test("commerceAttributesUrl builds the v19 attributes endpoint with pagination", () => {
  assert.equal(
    commerceAttributesUrl({ url: "https://site.bigmachines.com/" }, "oraclecpqo", "transaction", 0, 1000),
    "https://site.bigmachines.com/rest/v19/commerceProcesses/oraclecpqo/documents/transaction/attributes?offset=0&limit=1000",
  );
  assert.equal(
    commerceAttributesUrl({ url: "https://site.bigmachines.com" }, "oraclecpqo", "transactionLine", 1000, 500),
    "https://site.bigmachines.com/rest/v19/commerceProcesses/oraclecpqo/documents/transactionLine/attributes?offset=1000&limit=500",
  );
});

test("commerceAttributeMenuItemsUrl builds the v19 menuItems endpoint with pagination", () => {
  assert.equal(
    commerceAttributeMenuItemsUrl({ url: "https://site.bigmachines.com/" }, "oraclecpqo", "transaction", "status_t", 0, 1000),
    "https://site.bigmachines.com/rest/v19/commerceProcesses/oraclecpqo/documents/transaction/attributes/status_t/menuItems?offset=0&limit=1000",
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

test("dataTablesUrl and dataTableFieldsUrl build the v19 datatables endpoints with pagination", () => {
  assert.equal(
    dataTablesUrl({ url: "https://site.bigmachines.com/" }, 0, 1000),
    "https://site.bigmachines.com/rest/v19/datatables?offset=0&limit=1000",
  );
  assert.equal(
    dataTableFieldsUrl({ url: "https://site.bigmachines.com/" }, "Pricing Lookup", 0, 1000),
    "https://site.bigmachines.com/rest/v19/datatables/Pricing%20Lookup/fields?offset=0&limit=1000",
  );
});

test("dataTableRowCountUrl builds adminCustom with limit=1 and totalResults", () => {
  assert.equal(
    dataTableRowCountUrl({ url: "https://site.bigmachines.com/" }, "Pricing_Lookup"),
    "https://site.bigmachines.com/rest/v19/adminCustomPricing_Lookup?limit=1&totalResults=true",
  );
  assert.equal(
    dataTableRowCountUrl({ url: "https://site.bigmachines.com" }, "A B"),
    "https://site.bigmachines.com/rest/v19/adminCustomA%20B?limit=1&totalResults=true",
  );
});

test("parseDataTableRowCount reads totalResults from a CPQ page response", () => {
  assert.equal(parseDataTableRowCount({ totalResults: 42, items: [], limit: 1 }), 42);
  assert.equal(parseDataTableRowCount({ totalResults: 0 }), 0);
  assert.equal(parseDataTableRowCount({}), null);
  assert.equal(parseDataTableRowCount(null), null);
  assert.equal(parseDataTableRowCount({ totalResults: "nope" }), null);
});
