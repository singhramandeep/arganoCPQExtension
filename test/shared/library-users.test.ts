import assert from "node:assert/strict";
import { test } from "node:test";
import { planAllCode, serializeAllCodeIndex } from "../../src/shared/all-code.ts";
import { libraryUse } from "../../src/shared/library-users.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { commercePath, ROOT, utilPath } from "../helpers/script.ts";

const inAllCode = (file: string): string => `${ROOT}/all-code/${file}`;
const RULE = "Commerce Process/Quotes/Access Rule Action/Check.bml";
const PROCESSES = { [`${ROOT}/all-code/all-code-index.json`]: serializeAllCodeIndex(planAllCode([]).files, new Map([["Quotes", "proc"], ["Orders", "orders"]])) };

function indexWith(files: Record<string, string>): WorkspaceIndex {
  const index = new WorkspaceIndex();
  for (const [path, text] of Object.entries(files)) index.upsertFile(path, text);
  return index;
}

test("downloaded libraries, rules and configuration scripts that call a util library are its users", () => {
  const index = indexWith({
    ...PROCESSES,
    [utilPath("round2")]: "return 1;",
    [commercePath("total")]: "x = 1;\ny = util.round2(x);\nz = util.ROUND2(y);\nreturn z;",
    [commercePath("other")]: "// util.round2(x) is only a comment\nreturn 1;",
    [inAllCode(RULE)]: "return util.round2(1);",
    [inAllCode("Commerce Library Function/Quotes/Transaction/total.bml")]: "return util.round2(1);",
    [inAllCode("Configuration Price Amount/allEquipment/vision/Price.bml")]: "\n\nreturn util.round2(3);",
  });
  const { usedBy, uses } = libraryUse(index, { path: utilPath("round2"), code: "return 1;" });
  assert.deepEqual(uses, []);
  assert.deepEqual(usedBy?.users.map((u) => [u.name, u.lines]).sort(), [["Check", [1]], ["Price", [3]], ["total", [2, 3]]], "the library in All Code is the downloaded one");
  assert.equal(usedBy?.users.find((u) => u.name === "Check")?.location, "Commerce > Quotes > Access Rule > Access Rule Action");
  assert.deepEqual([usedBy?.rules, usedBy?.hidden], ["counted", 0]);
});

test("the copy in the Open Workspace takes the place of its rule, and says so", () => {
  const index = indexWith({ ...PROCESSES, [utilPath("a")]: "return 1;", [inAllCode(RULE)]: "return util.a();", [`${ROOT}/open-workspace/${RULE}`]: "\nreturn util.a();" });
  const users = libraryUse(index, { path: utilPath("a"), code: "" }).usedBy?.users ?? [];
  assert.deepEqual(users.map((u) => u.lines), [[2]]);
  assert.match(users[0].location, /\(your copy\)$/);
});

test("a commerce library is matched only in its own process, and the list says when rules are missing", () => {
  const inOrders = (name: string): string => commercePath(name).replace("/proc/", "/orders/");
  const index = indexWith({
    [commercePath("total")]: "return 1;",
    [commercePath("sum")]: "return commerce.total();",
    [inOrders("total")]: "return 1;",
    [inOrders("sum")]: "return commerce.total();",
  });
  const { usedBy } = libraryUse(index, { path: commercePath("total"), code: "" });
  assert.deepEqual(usedBy?.users.map((u) => u.path), [commercePath("sum")]);
  assert.equal(usedBy?.rules, "noAllCode");
  index.countServerScripts = false;
  assert.equal(libraryUse(index, { path: commercePath("total"), code: "" }).usedBy?.rules, "off");
});

test("the libraries a script uses come once each, with the place of their code", () => {
  const index = indexWith({ ...PROCESSES, [utilPath("a")]: "return 1;", [commercePath("total")]: "return 1;" });
  const code = "x = util.a() + util.A() + util.gone();\nreturn commerce.total();";
  assert.deepEqual(libraryUse(index, { path: inAllCode(RULE), code }), {
    usedBy: null,
    uses: [
      { kind: "util", name: "a", path: utilPath("a") },
      { kind: "util", name: "gone", path: null },
      { kind: "commerce", name: "total", path: commercePath("total") },
    ],
  });
});
