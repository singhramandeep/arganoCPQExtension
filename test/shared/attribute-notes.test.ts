// User Descriptions, order and Wrong marks of commerce attributes. Made-up names only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { attributeRows, copyAttributeNotes, countUses, describeAttribute, importAttributeNotes, markAttribute, moveAttribute, parseAttributeNotes, processAttributeLists, serializeAttributeNotes } from "../../src/shared/attribute-notes.ts";
import type { AttributeNotes, Move } from "../../src/shared/attribute-notes.ts";

const attr = (variableName: string, label = variableName, description = "") => ({ variableName, label, description, type: "Text", usageType: "General", userDefault: null, dateModified: null });
const FILE = {
  processVarName: "alpha",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("zeta_t"), attr("alfa_t", "Alfa", "First letter"), attr("bs_id"), attr("transactionID_t"), attr("_shipTo_t_city")],
  transactionLine: [attr("qty_l"), attr("_parent_doc_number"), attr("_document_number")],
};
const lists = processAttributeLists(FILE, []);
const [header, line] = lists;
const order = (notes: AttributeNotes, list = header): string[] => attributeRows(list, notes).map((r) => r.name);
const move = (notes: AttributeNotes, name: string, ...moves: Move[]): AttributeNotes => moves.reduce((n, m) => moveAttribute(n, header, name, m), notes);

test("the key attributes are first, then the most used, then by name", () => {
  const notes = countUses({}, "header", new Map([["zeta_t", 3]]));
  assert.deepEqual(order(notes), ["bs_id", "transactionID_t", "zeta_t", "_transaction_shipTo_t_city", "alfa_t"]);
  assert.deepEqual(order(notes, line), ["_document_number", "_parent_doc_number", "qty_l"]);
});

test("the first Up joins the end of the fixed group, and Down on its last row leaves it", () => {
  const top = (notes: AttributeNotes): string[] => attributeRows(header, notes).filter((r) => r.fixed).map((r) => r.name);
  assert.deepEqual(top(move({}, "alfa_t", "up")), ["bs_id", "transactionID_t", "alfa_t"]);
  assert.deepEqual(top(move({}, "alfa_t", "up", "up")), ["bs_id", "alfa_t", "transactionID_t"]);
  assert.deepEqual(top(move({}, "alfa_t", "top")), ["alfa_t", "bs_id", "transactionID_t"]);
  assert.deepEqual(top(move({}, "bs_id", "up")), ["bs_id", "transactionID_t"]);
  assert.deepEqual(top(move({}, "bs_id", "down")), ["transactionID_t", "bs_id"]);
  assert.deepEqual(top(move({}, "bs_id", "down", "down")), ["transactionID_t"]);
  assert.deepEqual(top(move(move({}, "bs_id", "down", "down"), "transactionID_t", "down")), [], "an emptied group stays empty");
  assert.deepEqual(move({}, "alfa_t", "down"), {});
  assert.deepEqual(move({}, "unknown_t", "top"), {});
});

test("a name CPQ stops returning keeps its place and its note", () => {
  const notes = describeAttribute(move({}, "alfa_t", "top"), "header", "alfa_t", "Mine");
  const [without] = processAttributeLists({ ...FILE, transaction: FILE.transaction.filter((a) => a.variableName !== "alfa_t") }, []);
  const changed = moveAttribute(notes, without, "zeta_t", "up");
  assert.equal(attributeRows(header, changed).find((r) => r.name === "alfa_t")?.fixed, true);
  assert.equal(attributeRows(header, changed).find((r) => r.name === "alfa_t")?.userDescription, "Mine");
});

test("an empty User Description and a removed mark leave nothing behind", () => {
  const notes = markAttribute(describeAttribute({}, "header", "alfa_t", " My \n text "), "header", "alfa_t", true);
  const [row] = attributeRows(header, notes).filter((r) => r.name === "alfa_t");
  assert.deepEqual([row.userDescription, row.cpqText, row.wrong], ["My text", "First letter", true]);
  const cleared = describeAttribute(markAttribute(notes, "header", "alfa_t", false), "header", "alfa_t", " ");
  assert.equal(cleared.header?.attributes.size, 0);
});

test("the notes survive saving and reading", () => {
  const notes = countUses(describeAttribute(move({}, "alfa_t", "top"), "line", "qty_l", "Pieces"), "header", new Map([["zeta_t", 2]]));
  assert.deepEqual(parseAttributeNotes(serializeAttributeNotes(notes)), notes);
});

test("a file with any part that cannot be read is refused as a whole", () => {
  assert.deepEqual(parseAttributeNotes("{}"), {});
  const bad = ["", "{", "[]", `{"header":[]}`, `{"header":{}}`, `{"header":{"attributes":{"a":"text"}}}`, `{"header":{"attributes":{"a":{"userDescription":1}}}}`, `{"line":{"attributes":{},"fixed":"a"}}`, `{"line":{"attributes":{},"uses":{"a":"1"}}}`];
  for (const text of bad) assert.equal(parseAttributeNotes(text), null, text);
});

test("the first run takes over typed User Descriptions and the counts, but not CPQ's own texts", () => {
  const row = (name: string, description: string, user: string, used: number): string => `| \`${name}\` | Label | Text | ${description} | ${user} | ${used} |`;
  const head = "| Variable Name | Label | Type | Description | User Description | Used In |\n| --- | --- | --- | --- | --- | --- |";
  const markdown = ["## Header (transaction) Variables", head, row("alfa_t", "First letter", "First letter", 4), row("zeta_t", "", "Label", 2), row("_shipTo_t_city", "", "City \\| town", 1), row("gone_t", "Old", "Still wanted", 1), "## Line (transactionLine) Variables", head, row("qty_l", "", "Pieces", 9)].join("\n");
  const notes = importAttributeNotes(markdown, lists);
  assert.deepEqual([...(notes.header?.attributes ?? [])], [["_transaction_shipTo_t_city", { userDescription: "City | town" }], ["gone_t", { userDescription: "Still wanted" }]]);
  assert.deepEqual([...(notes.line?.attributes ?? [])], [["qty_l", { userDescription: "Pieces" }]]);
  assert.equal(notes.header?.uses?.get("alfa_t"), 4);
  assert.deepEqual(importAttributeNotes("", lists), {});
});

test("copying fills only what is empty here, for attributes that exist here, and counts it", () => {
  const theirs = [["alfa_t", "Theirs"], ["zeta_t", "Theirs"], ["gone_t", "Theirs"]].reduce((n, [name, text]) => describeAttribute(n, "header", name, text), markAttribute(move({}, "zeta_t", "top"), "header", "alfa_t", true));
  const mine = describeAttribute({}, "header", "alfa_t", "Mine");
  const copied = copyAttributeNotes(mine, theirs, lists);
  assert.deepEqual([copied.descriptions, copied.marks, copied.orders], [1, 1, 1]);
  const rows = new Map(attributeRows(header, copied.notes).map((r) => [r.name, r]));
  assert.deepEqual([rows.get("alfa_t")?.userDescription, rows.get("alfa_t")?.wrong, rows.get("zeta_t")?.userDescription], ["Mine", true, "Theirs"]);
  assert.equal(copied.notes.header?.attributes.has("gone_t"), false);
  assert.equal(order(copied.notes)[0], "zeta_t");
  assert.equal(copyAttributeNotes(move(mine, "bs_id", "down"), theirs, lists).orders, 0, "an own order is kept");
});
