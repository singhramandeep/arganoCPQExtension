import { test } from "node:test";
import assert from "node:assert/strict";
import { libraryInDownload } from "../../src/shared/latest-library.ts";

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
