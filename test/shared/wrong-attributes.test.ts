// What the Attributes panel's Wrong marks and order change while the user writes a script. Made-up names only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { knownCommerceAttributesFrom } from "../../src/shared/attribute-lists.ts";
import { attributeRows, processAttributeLists } from "../../src/shared/attribute-notes.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { buildMetaPanelModel } from "../../src/shared/meta-panel-model.ts";
import { createMetaTemplate, serializeMeta } from "../../src/shared/meta.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { serializeSystemAttributes } from "../../src/shared/system-attributes.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const DIR = `${ENV}/commerceAndDocuments/processDefinition/alpha/transaction/libraries/a_c`;
const attr = (variableName: string) => ({ variableName, label: "", description: "", type: "Text", usageType: "General", userDefault: null, dateModified: null });
const FILE = { processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attr("bad_t"), attr("good_t"), attr("top_t"), attr("_ship_city")], transactionLine: [attr("bad_l"), attr("good_l")] };
const wrong = { wrong: true };
const NOTES = { header: { fixed: ["top_t"], attributes: { bad_t: wrong, _transaction_ship_city: wrong } }, line: { attributes: { bad_l: wrong } } };

function context(source: string) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  index.upsertFile(`${ENV}/metadata/alpha/attributes.json`, JSON.stringify(FILE));
  index.upsertFile(`${ENV}/metadata/system-attributes.json`, serializeSystemAttributes([{ variableName: "_flag", label: "", description: "", type: null }]));
  index.upsertFile(`${ENV}/metadata/alpha/attribute-notes.json`, JSON.stringify(NOTES));
  index.upsertFile(`${ENV}/metadata/attribute-notes.json`, JSON.stringify({ system: { attributes: { _flag: wrong } } }));
  index.upsertFile(`${DIR}/a_c.bml`, source);
  index.upsertFile(`${DIR}/a_c-meta.json`, serializeMeta({ ...createMetaTemplate("commerce", "a_c", "A"), mainDocAttributes: ["bad_t", "good_t"] }));
  return { index, catalog, path: `${DIR}/a_c.bml`, options: DEFAULT_OPTIONS };
}
const labels = (source: string): string[] => {
  const entries = completionsAt(createScriptContext(context(source))!, source.length).filter((e) => /_[tl]$|^_flag$|city$/.test(e.label));
  return entries.sort((a, b) => (a.sortText ?? a.label).localeCompare(b.sortText ?? b.label)).map((e) => e.label);
};
const warnings = (source: string): string[] => diagnose(context(source)).filter((d) => d.code === "wrong-attribute").map((d) => source.slice(d.start, d.end));

test("completion leaves out Wrong attributes and uses the panel's order, also in return strings", () => {
  assert.deepEqual(labels("x = "), ["top_t", "good_t", "good_l"]);
  assert.deepEqual(labels('return "1~'), ["top_t", "good_t"]);
});

test("a script that uses a Wrong attribute gets a warning at each use", () => {
  assert.deepEqual(warnings("x = bad_t + good_t + bad_t;"), ["bad_t", "bad_t"]);
  assert.deepEqual(warnings("for line in transactionLine { y = line.bad_l; z = line.bad_t; }"), ["bad_l"]);
  assert.deepEqual(warnings('r = bmql("SELECT a FROM T WHERE b = $bad_t AND c = $good_t");'), ["bad_t"]);
  const query = 'r = bmql("SELECT a FROM T WHERE b = $bad_t2 AND c = $bad_t AND d = $bad_t");';
  const starts = diagnose(context(query)).filter((d) => d.code === "wrong-attribute").map((d) => d.start);
  assert.deepEqual(starts, [query.indexOf("$bad_t ") + 1, query.lastIndexOf("$bad_t") + 1]);
  assert.deepEqual(warnings("if (_flag) { x = 1; }"), ["_flag"]);
  assert.deepEqual(warnings('return "1~bad_t~1|" + "1~_ship_city~x|" + "1~good_t~1|";'), ["bad_t", "_ship_city"]);
  const [found] = diagnose(context("x = bad_t;")).filter((d) => d.code === "wrong-attribute");
  assert.equal(found.severity, "warning");
  assert.match(found.message, /Marked as wrong in the Attributes panel/);
});

test("the warning can be silenced for one line", () => {
  assert.deepEqual(warnings("x = bad_t; //bml-ignore wrong-attribute\ny = bad_t;"), ["bad_t"]);
});

test("a mark that is removed, or a deleted notes file, brings the attribute back", () => {
  const { index } = context("");
  const isWrong = (): boolean => index.lookupCommerceAttribute(`${DIR}/a_c.bml`, "bad_t")?.wrong === true;
  assert.equal(isWrong(), true);
  index.upsertFile(`${ENV}/metadata/alpha/attribute-notes.json`, "{ broken");
  assert.equal(isWrong(), true, "a broken file changes nothing");
  index.removeFile(`${ENV}/metadata/alpha/attribute-notes.json`);
  assert.equal(isWrong(), false);
});

test("the Metadata panel offers the panel's order without Wrong attributes, and keeps the ones already listed", () => {
  const meta = { ...createMetaTemplate("commerce", "a_c", "A"), mainDocAttributes: ["bad_t"] };
  const [header] = processAttributeLists(FILE, []);
  const notes = { header: { fixed: ["top_t"], attributes: new Map([["bad_t", { wrong: true as const }], ["_transaction_ship_city", { wrong: true as const }]]) } };
  const model = buildMetaPanelModel({ meta, kind: "commerce", source: "", knownAttributes: knownCommerceAttributesFrom(FILE, []), libraries: [], attributeRows: { mainDocAttributes: attributeRows(header, notes) } });
  const section = model.sections.find((s) => s.list === "mainDocAttributes");
  assert.deepEqual(section?.choices, ["top_t", "good_t"]);
  assert.deepEqual(section?.entries.map((e) => e.name), ["bad_t"]);
});
