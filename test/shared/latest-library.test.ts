import { test } from "node:test";
import assert from "node:assert/strict";
import { differentPart, latestDecision, libraryInDownload } from "../../src/shared/latest-library.ts";

const file = (path: string, text: string) => ({ path, data: new TextEncoder().encode(text) });
const REL = "developerTools/bmlLibrary/tax/tax.bml";

test("only the files of the library are taken, whatever the case of the path", () => {
  const found = libraryInDownload(
    [
      file("developerTools/bmlLibrary/tax/tax.bml", "return 1;"),
      file("developerTools/bmlLibrary/Tax/tax-meta.json", "{}"),
      file("developerTools/bmlLibrary/taxRate/taxRate.bml", "return 2;"),
      file("commerceAndDocuments/processDefinition/p/transaction/libraries/tax/tax.bml", "return 3;"),
    ],
    "developerTools/bmlLibrary/Tax/Tax.bml",
  );
  assert.equal(found?.bml, "return 1;");
  assert.equal(found?.meta, "{}");
  assert.deepEqual(found?.files.map((f) => f.path), ["developerTools/bmlLibrary/tax/tax.bml", "developerTools/bmlLibrary/Tax/tax-meta.json"]);
});

test("a library that is not in the download is null, also when only its Meta file is left", () => {
  assert.equal(libraryInDownload([file("developerTools/bmlLibrary/other/other.bml", "")], REL), null);
  assert.equal(libraryInDownload([file("developerTools/bmlLibrary/tax/tax-meta.json", "{}")], REL), null);
});

test("line endings are no difference, and a download without a Meta file leaves the local one alone", () => {
  assert.equal(differentPart({ bml: "a;\r\nb;\r\n", meta: "{\r\n}" }, { bml: "a;\nb;\n", meta: "{\n}" }), null);
  assert.equal(differentPart({ bml: "a;", meta: "{}" }, { bml: "a;", meta: null }), null);
  assert.equal(differentPart({ bml: "a;", meta: null }, { bml: "a;", meta: "{}" }), "meta");
  assert.equal(differentPart({ bml: "a;", meta: "{}" }, { bml: "b;", meta: "[]" }), "code");
});

test("only a difference with local changes needs a question", () => {
  const cpq = { bml: "b;", meta: null };
  assert.equal(latestDecision({ bml: "b;", meta: null }, cpq, true), "latest");
  assert.equal(latestDecision({ bml: "a;", meta: null }, cpq, false), "replace");
  assert.equal(latestDecision({ bml: "a;", meta: null }, cpq, true), "ask");
});
