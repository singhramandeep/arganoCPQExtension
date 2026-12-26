import assert from "node:assert/strict";
import { test } from "node:test";
import { planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { buildCopyMetadata } from "../../src/shared/meta-actions.ts";
import { serializeMeta } from "../../src/shared/meta.ts";
import { originPathOf, serializeOrigin } from "../../src/shared/open-workspace.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { attributeUsers, dataTableUsers } from "../../src/shared/usages.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog, commercePath, ROOT, utilPath } from "../helpers/script.ts";

const RULE = "Commerce Process/Quotes/Access Rule Action/Check.bml";
const LIBRARY = "Commerce Library Function/Quotes/Transaction/total.bml";
const PRICE = "Configuration Price Amount/allEquipment/vision/Price.bml";
const inAllCode = (file: string): string => `${ROOT}/all-code/${file}`;
const inOpen = (file: string): string => `${ROOT}/open-workspace/${file}`;

function indexWith(files: Record<string, string>): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.upsertFile(`${ROOT}/all-code/all-code-index.json`, serializeAllCodeIndex(planAllCode([]).files, new Map([["Quotes", "proc"], ["Orders", "orders"]])));
  for (const [path, text] of Object.entries(files)) index.upsertFile(path, text);
  return index;
}

const codes = (index: WorkspaceIndex, path: string): string[] =>
  diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).filter((d) => d.severity === "error" || d.severity === "warning").map((d) => `${d.code}:${d.data?.name ?? ""}`);

test("a rule of All Code counts as a user, and its library does not count again", () => {
  const index = indexWith({
    [commercePath("total")]: "return status_t;",
    [inAllCode(LIBRARY)]: "return status_t;",
    [inAllCode(RULE)]: "return status_t;",
    [inAllCode("Commerce Process/Orders/Access Rule Action/Check.bml")]: "return status_t;",
    [inAllCode(PRICE)]: "return status_t;",
  });
  assert.deepEqual(attributeUsers(index, commercePath("total"), "status_t"), [inAllCode(RULE), commercePath("total")].sort(), "not the other process, and not configuration");
  assert.deepEqual(attributeUsers(index, inAllCode(RULE), "status_t"), [inAllCode(RULE), commercePath("total")].sort(), "the same list from a read-only file");
});

test("an edited copy counts in place of its All Code file", () => {
  const index = indexWith({ [inAllCode(RULE)]: "return status_t;", [inOpen(RULE)]: "return status_t;" });
  assert.deepEqual(attributeUsers(index, commercePath("x"), "status_t"), [inOpen(RULE)]);
  index.upsertFile(inOpen(RULE), "return 1;");
  assert.deepEqual(attributeUsers(index, commercePath("x"), "status_t"), [], "the copy no longer uses it");
});

test("a process that is not selected or not known does not count, and the setting leaves all out", () => {
  const unknown = inAllCode("Commerce Process/Unknown/Rule/A.bml");
  const index = indexWith({ [inAllCode(RULE)]: "return status_t;", [unknown]: "return status_t;" });
  index.countServerScripts = false;
  assert.deepEqual(attributeUsers(index, commercePath("x"), "status_t"), []);
  index.countServerScripts = true;
  assert.deepEqual(attributeUsers(index, utilPath("x"), "status_t"), [inAllCode(RULE)]);
  index.setSelections(new Map([[ROOT.toLowerCase(), new Set(["orders"])]]));
  assert.deepEqual(attributeUsers(index, utilPath("x"), "status_t"), []);
});

test("configuration counts as a user of a data table", () => {
  const index = indexWith({ [inAllCode(PRICE)]: 'r = bmql("select Price from Prices");\nreturn "";' });
  assert.deepEqual(dataTableUsers(index, utilPath("x"), "prices"), [inAllCode(PRICE)]);
});

test("no library lookup, reference or script list finds a copy", () => {
  const index = indexWith({ [utilPath("trimAll")]: "return 1;", [inOpen("Util Library Function/trimAll.bml")]: "return 2;", [inAllCode(RULE)]: "return util.trimAll();" });
  const library = index.resolve(inOpen(RULE), "util", "trimAll");
  assert.equal(library?.codePath, utilPath("trimAll"));
  assert.deepEqual(index.referencesTo(library!), [], "Rename must not edit All Code");
  assert.equal(index.entries().length, 1);
});

test("All Code reports nothing, also no syntax error", () => {
  const index = indexWith({ [inAllCode(RULE)]: "if (a > { nonsense" });
  assert.deepEqual(diagnose({ path: inAllCode(RULE), index, catalog, options: DEFAULT_OPTIONS }), []);
});

test("a new commerce copy has no warning about names, and a name typed later has one", () => {
  const code = 'total = 0;\nfor line in transactionLine {\n  total = total + line.price_l + line.oddOne;\n}\nif (status_t == "x" and strangeName == "y") {\n  total = 1;\n}\nreturn total;\n';
  const meta = buildCopyMetadata({ kind: "commerce", variableName: "Check", source: code });
  assert.deepEqual([meta.mainDocAttributes, meta.subDocAttributes, meta.namesFromCpq], [["status_t"], ["price_l"], ["oddOne", "strangeName"]]);
  const path = inOpen(RULE);
  const index = indexWith({ [path]: code, [path.replace(".bml", "-meta.json")]: serializeMeta(meta) });
  assert.deepEqual(codes(index, path).filter((c) => /undefined|attribute|metadata|script/.test(c)), []);
  index.upsertFile(path, code.replace("return total;", "return total + newName;"));
  assert.ok(codes(index, path).includes("undefined-attribute:newName"));
});

test("a configuration copy has syntax errors but no warning about names", () => {
  const path = inOpen(PRICE);
  const index = indexWith({ [path]: "return notKnown;" });
  assert.deepEqual(codes(index, path), []);
  index.upsertFile(path, "if (a > { nonsense");
  assert.ok(codes(index, path).some((c) => c.startsWith("syntax")));
});

test("the origin file gives the process when All Code is not there", () => {
  const index = new WorkspaceIndex();
  index.upsertFile(originPathOf(inOpen(RULE)), serializeOrigin({ code: "", location: "", added: "", modified: "", process: "proc", seen: null }));
  assert.equal(index.processOf(inOpen(RULE)), "proc");
  index.removeFile(originPathOf(inOpen(RULE)));
  assert.equal(index.processOf(inOpen(RULE)), null);
});
