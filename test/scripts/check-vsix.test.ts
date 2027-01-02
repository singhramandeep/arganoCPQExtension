import { test } from "node:test";
import assert from "node:assert/strict";
import { findForbiddenEntries, findLeakedTerms, findMissingEntries, isTooLarge, termsFromReport } from "../../scripts/check-vsix.ts";

test("terms are taken from the hosts and e-mail lines of a scan report", () => {
  const report = [
    "**Hosts (2)**: acmetest1.bigmachines.com, example.com",
    "**Emails (2)**: jane.doe@acmeco.com, bot@oracle.com",
    "**URLs (1)**",
  ].join("\n");
  const terms = termsFromReport(report);
  assert.ok(terms.includes("acmetest1.bigmachines.com"));
  assert.ok(terms.includes("acmetest1"));
  assert.ok(terms.includes("jane.doe@acmeco.com"));
  assert.ok(terms.includes("jane.doe"));
  assert.ok(terms.includes("acmeco"));
  assert.ok(!terms.includes("example.com"));
  assert.ok(!terms.includes("oracle"), "well-known vendor domains are not customer terms");
});

test("only the runtime files may be in the package", () => {
  const entries = ["extension/package.json", "extension/dist/client.cjs", "extension/resources/catalog.json", "extension/samples/universal.zip", "extension/src/server/server.ts", "extension/test/fixtures/zip/a.bml", "extension/scan-report/x.md", "extension/node_modules/x/index.js", "extension/dist/client.cjs.map"];
  assert.deepEqual(findForbiddenEntries(entries), [
    "extension/samples/universal.zip",
    "extension/src/server/server.ts",
    "extension/test/fixtures/zip/a.bml",
    "extension/scan-report/x.md",
    "extension/node_modules/x/index.js",
    "extension/dist/client.cjs.map",
  ]);
});

test("required files must be present", () => {
  assert.deepEqual(findMissingEntries(["extension/package.json"]), ["extension/dist/client.cjs", "extension/dist/server.cjs", "extension/dist/mcp.cjs", "extension/dist/claude-hook.cjs", "extension/dist/assistant-write-hook.cjs", "extension/resources/catalog.json", "extension/resources/examples.json", "extension/resources/arity-observed.json", "extension/resources/password-words.json", "extension/resources/guide/contents.json", "extension/resources/guide/user-guide/settings.md", "extension/resources/ai/bml.instructions.md", "extension/resources/ai/INDEX.md"]);
});

test("customer terms are found in file contents, case-sensitively", () => {
  const files = new Map([
    ["extension/resources/a.json", 'x "AcmeCorpSecret" y'],
    ["extension/resources/b.json", "clean"],
  ]);
  assert.deepEqual(findLeakedTerms(files, ["AcmeCorpSecret", "acmecorpsecret", "nothere"]), [{ file: "extension/resources/a.json", term: "AcmeCorpSecret" }]);
});

test("stray files under resources are refused even when .vscodeignore lets them through", () => {
  const entries = [
    "extension/resources/topics/01-script-types.md",
    "extension/resources/topics/others",
    "extension/resources/client-export.csv",
    "extension/resources/catalog.json",
    "extension/resources/guide/images/hover.webp",
    "extension/resources/icons/bml-dark.svg",
  ];
  assert.deepEqual(findForbiddenEntries(entries), ["extension/resources/topics/others", "extension/resources/client-export.csv"]);
});

test("a package that is too large is refused", () => {
  assert.deepEqual([5_000_000, 7_000_000].map(isTooLarge), [false, true]);
});

test("the database and the console of the access service are never in the package", () => {
  const entries = ["extension/service/migrations/0001_tables.sql", "extension/console/src/main.ts"];
  assert.deepEqual(findForbiddenEntries([...entries, "extension/package.json"]), entries);
});
