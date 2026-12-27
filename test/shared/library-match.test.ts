// Pairing the libraries of All Code with the downloaded ones, and the names of processes and products. All names are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { processTitle, productNames, productPathTitle, productTitle, withVariableName } from "../../src/shared/cpq-names.ts";
import { isSameCode, matchOf, pairLibraries } from "../../src/shared/library-match.ts";

const lib = (name: string, code: string) => ({ name, code });
const states = (local: ReturnType<typeof lib>[], allCode: ReturnType<typeof lib>[]): string[] =>
  pairLibraries(local, allCode).map((p) => `${p.state}: ${p.local?.name ?? "-"} / ${p.allCode?.name ?? "-"}`).sort();

test("libraries are paired by CPQ name, and every library is in exactly one pair", () => {
  const local = [lib("Get Rate", "a"), lib("Changed", "a"), lib("Not deployed", "a")];
  const allCode = [lib("get rate", "a\r\n"), lib("Changed", "b"), lib("Not in the zip", "a")];
  assert.deepEqual(states(local, allCode), ["different: Changed / Changed", "onlyAllCode: - / Not in the zip", "onlyLocal: Not deployed / -", "same: Get Rate / get rate"]);
});

test("a name that Windows does not accept is compared as All Code writes it", () => {
  assert.deepEqual(states([lib("Rate: EMEA?", "a")], [lib("Rate- EMEA-", "a")]), ["same: Rate: EMEA? / Rate- EMEA-"]);
});

test("two libraries with the same name are paired by code, and not at all when that says nothing", () => {
  assert.deepEqual(states([lib("Keys", "a"), lib("Keys", "b")], [lib("Keys", "b"), lib("Keys", "a")]), ["same: Keys / Keys", "same: Keys / Keys"]);
  assert.deepEqual(states([lib("Keys", "a"), lib("Keys", "b")], [lib("Keys", "a"), lib("Keys", "c")]), ["different: Keys / Keys", "same: Keys / Keys"]);
  assert.deepEqual(states([lib("Keys", "a"), lib("Keys", "b")], [lib("Keys", "c")]), ["notCertain: - / Keys", "notCertain: Keys / -", "notCertain: Keys / -"]);
});

test("the library of one script is the one with its name, and with its code when there are several", () => {
  const local = [lib("Keys", "a"), lib("Keys", "b"), lib("Rate", "x")];
  assert.equal(matchOf(lib("Keys", "b"), local).library, local[1]);
  assert.equal(matchOf(lib("Keys", "c"), local).library, null);
  assert.equal(matchOf(lib("rate", "changed"), local).library, local[2]);
  assert.equal(matchOf(lib("None", "x"), local).library, null);
});

test("a library that belongs to another script with the same name is not the library of this one", () => {
  const [local] = [lib("Keys", "a")];
  const [first, second] = [lib("Keys", "a"), lib("Keys", "b")];
  assert.equal(matchOf(first, [local], [second]).library, local);
  assert.equal(matchOf(second, [local], [first]).library, null);
  assert.equal(matchOf(second, [lib("Keys", "changed")], [first]).library, null, "it can be either of them");
});

test("only line ends and the space around the code are ignored", () => {
  assert.ok(isSameCode("\uFEFFa;\r\nb;\r\n", "a;\nb;"));
  assert.ok(!isSameCode("a; b;", "a;  b;"));
});

test("a process shows CPQ's name before the label in the settings, and never the label Default", () => {
  const fromCpq = [["Oracle Quote to Order", "oraclecpqo"]] as const;
  assert.equal(processTitle("oraclecpqo", fromCpq, "My label"), "Oracle Quote to Order (oraclecpqo)");
  assert.equal(processTitle("oraclecpqo", [], "My label"), "My label (oraclecpqo)");
  assert.equal(processTitle("oraclecpqo", [], "Default"), "oraclecpqo");
  assert.equal(withVariableName("same", "same"), "same");
});

test("a product shows its CPQ name, and one that is not known its variable name", () => {
  const names = productNames([{ path: ["lamps", "desk"], label: "Desk Lamps" }], [{ variableName: "lamps", label: "Lamps" }, { variableName: "pendant_f", label: "Pendant" }]);
  assert.equal(productTitle(["allEquipment"], names), "All Products");
  assert.equal(productTitle(["allEquipment", "lamps", "desk"], names), "Desk Lamps (desk)");
  assert.equal(productPathTitle(["allEquipment", "pendant_f", "line"], names), "Pendant (pendant_f) > line");
});
