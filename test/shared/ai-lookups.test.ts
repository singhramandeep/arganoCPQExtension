// Lookups behind #bmlAttribute, #bmlLibraries and #bmlDataTable (CAPABILITIES.md A5). Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  librarySignature,
  parseLibraryDirectory,
  searchAttributes,
  searchDataTables,
  searchLibraries,
  wrongAttributeNamed,
  wordsOf,
} from "../../src/shared/ai-lookups.ts";
import { importAttributeNotes, markAttribute, moveAttribute, processAttributeLists } from "../../src/shared/attribute-notes.ts";
import type { ProcessAttributesFile } from "../../src/shared/attributes.ts";
import type { DataTablesFile } from "../../src/shared/data-tables.ts";
import { composeAiRules } from "../../src/shared/ai-knowledge.ts";

const attr = (variableName: string, label: string, type: string, description = "", menu?: string[]) => ({
  variableName,
  label,
  type,
  description,
  usageType: "Data",
  userDefault: null,
  dateModified: null,
  ...(menu ? { menuItems: menu.map((v) => ({ value: v, displayText: v })) } : {}),
});

const attributes: ProcessAttributesFile = {
  processVarName: "widgetProc",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("orderStatus_t", "Order Status", "Menu", "", ["Draft", "Ordered"]), attr("gizmoCode_t", "Gizmo Code", "Text")],
  transactionLine: [
    attr("gadgetString_l", "Gadget String", "Text", "Built gadget configuration string"),
    attr("gadgetPattern_l", "Configured Pattern", "Text"),
    attr("lineState_l", "Line Status", "Menu", "", ["Active", "Cancelled"]),
  ],
};

const commonVariables = `# Commonly Used BML Variables (widgetProc)

## Header (transaction) Variables

| Variable Name | Label | Type | Description | User Description | Used In |
| --- | --- | --- | --- | --- | --- |
| \`orderStatus_t\` | Order Status | Menu |  | Quote order state \\| set by integration | 40 |

## Line (transactionLine) Variables

| Variable Name | Label | Type | Description | User Description | Used In |
| --- | --- | --- | --- | --- | --- |
| \`lineState_l\` | Line Status | Menu |  | Cancelled lines are skipped | 55 |
| \`gadgetString_l\` | Gadget String | Text | Built gadget configuration string | Built gadget configuration string | 12 |
`;

test("wordsOf splits identifiers and drops attribute suffixes", () => {
  assert.deepEqual(wordsOf("gadgetPattern_l"), ["gadget", "pattern"]);
  assert.deepEqual(wordsOf("the Line Status"), ["line", "status"]);
});

const notes = importAttributeNotes(commonVariables, processAttributeLists(attributes, null));

test("a business term finds the attribute by label and description, with type and menu values", () => {
  const [first] = searchAttributes(attributes, notes, "configured pattern", "line");
  assert.equal(first.variableName, "gadgetPattern_l");
  const [status] = searchAttributes(attributes, notes, "cancelled line status", "line");
  assert.equal(status.variableName, "lineState_l");
  assert.deepEqual(status.menuValues, ["Active", "Cancelled"]);
  assert.equal(status.userDescription, "Cancelled lines are skipped");
});

test("an exact variable name wins, level filters, and unknown words find nothing", () => {
  assert.equal(searchAttributes(attributes, notes, "gizmoCode_t")[0].variableName, "gizmoCode_t");
  assert.ok(searchAttributes(attributes, notes, "status", "header").every((m) => m.level === "header"));
  assert.deepEqual(searchAttributes(attributes, notes, "zzz unknown"), []);
});

test("equal matches keep the order of the Attributes panel, and a Wrong attribute is never offered", () => {
  const found = (n: typeof notes): string[] => searchAttributes(attributes, n, "gadget", "line").map((m) => m.variableName);
  assert.deepEqual(found(notes), ["gadgetString_l", "gadgetPattern_l"]);
  const [, line] = processAttributeLists(attributes, null);
  assert.deepEqual(found(moveAttribute(notes, line, "gadgetPattern_l", "top")), ["gadgetPattern_l", "gadgetString_l"]);
  const marked = markAttribute(notes, "line", "gadgetString_l", true);
  assert.deepEqual(wrongAttributeNamed(attributes, marked, "GadgetString_l"), { name: "gadgetString_l", level: "line" });
  assert.equal(wrongAttributeNamed(attributes, marked, "gadgetString_l", "header"), undefined, "the mark is for the line attribute only");
  assert.equal(wrongAttributeNamed(attributes, marked, "gadgetPattern_l"), undefined);
  assert.deepEqual(found(marked), ["gadgetPattern_l"]);
  assert.deepEqual(searchAttributes(attributes, marked, "gadgetString_l", "line").map((m) => m.variableName), ["gadgetPattern_l"]);
});

const directory = `# Library Directory

## Util Libraries

| Library | Summary | LOC | Called By | Calls | User Notes |
| --- | --- | ---: | --- | --- | --- |
| [splitWidgetText](../developerTools/bmlLibrary/splitWidgetText/splitWidgetText.bml) | Splits a string into chunks of 255 characters. | 20 | — | — | <!-- h:v2:abc --> |
| [getGizmoToken](../developerTools/bmlLibrary/getGizmoToken/getGizmoToken.bml) | Returns an auth header for REST calls. | 30 | — | — | Use for v19 calls <!-- h:v2:def --> |

## Commerce Libraries (widgetProc)

| Library | Summary | LOC | Called By | Calls | User Notes |
| --- | --- | ---: | --- | --- | --- |
| [setGadgetString](../commerceAndDocuments/processDefinition/widgetProc/transaction/libraries/setGadgetString/setGadgetString.bml) | Sets the gadget string on each line. | 40 | — | — |  |
`;

test("library-directory.md rows keep kind, process, path and notes without the hash tag", () => {
  const rows = parseLibraryDirectory(directory);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].userNotes, "Use for v19 calls");
  assert.deepEqual({ kind: rows[2].kind, process: rows[2].process }, { kind: "commerce", process: "widgetProc" });
  assert.equal(rows[2].relPath, "../commerceAndDocuments/processDefinition/widgetProc/transaction/libraries/setGadgetString/setGadgetString.bml");
});

test("libraries are found by purpose or by name, and filtered by kind", () => {
  const rows = parseLibraryDirectory(directory);
  assert.equal(searchLibraries(rows, "split string")[0].variableName, "splitWidgetText");
  assert.equal(searchLibraries(rows, "util.getGizmoToken")[0].variableName, "getGizmoToken");
  assert.deepEqual(searchLibraries(rows, "auth header", "commerce"), []);
});

test("the signature comes from -meta.json", () => {
  assert.equal(
    librarySignature("util", { variableName: "splitWidgetText", returnType: "String[]", parameters: [{ name: "text", type: "String" }, { name: "size", type: "Integer" }] }),
    "String[] util.splitWidgetText(String text, Integer size)",
  );
});

test("data tables: exact name returns all columns, words return the best tables", () => {
  const col = (name: string, key = false) => ({ name, type: "String", description: "", key, index: false, order: null });
  const file: DataTablesFile = {
    fetchedAt: "",
    environment: "",
    tables: [
      { name: "GadgetPrices", description: "List prices per gadget", isLive: true, folder: null, columns: [col("gadgetCode", true), col("listPrice")] },
      { name: "WidgetRegions", description: "", isLive: true, folder: null, columns: [col("region")] },
    ],
  };
  const exact = searchDataTables(file, "gadgetprices");
  assert.equal(exact.length, 1);
  assert.deepEqual(exact[0].columns[0], { name: "gadgetCode", type: "String", key: true });
  assert.equal(searchDataTables(file, "price list")[0].name, "GadgetPrices");
});

test("a data table match says how many records it has, when they were counted, and which columns are indexed", () => {
  const table = (name: string, extra: object) => ({ name, description: "", isLive: true, folder: null, columns: [{ name: "code", type: "String", description: "", key: false, index: true, order: 1 }], ...extra });
  const file = { fetchedAt: "", environment: "DEV", tables: [table("Big", { rowCount: 5001, rowCountAt: "2026-12-20T10:00:00Z" }), table("Small", { rowCount: 5000, rowCountAt: "2026-12-20T10:00:00Z" }), table("Unknown", {})] };
  const facts = (name: string) => {
    const { records, recordsCountedAt, largeTable, columns } = searchDataTables(file, name)[0];
    return { records, recordsCountedAt, largeTable, columns };
  };
  const columns = [{ name: "code", type: "String", index: true }];
  assert.deepEqual(facts("Big"), { records: 5001, recordsCountedAt: "2026-12-20T10:00:00Z", largeTable: true, columns });
  assert.deepEqual(facts("Small"), { records: 5000, recordsCountedAt: "2026-12-20T10:00:00Z", largeTable: undefined, columns });
  assert.deepEqual(facts("Unknown"), { records: "not known", recordsCountedAt: undefined, largeTable: undefined, columns });
});

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

test("every tool the agent lists is contributed by this extension or is a built-in alias", () => {
  const agent = readFileSync(new URL("../../resources/ai/bml-developer.agent.md", import.meta.url), "utf8");
  const refs = new Set((pkg.contributes.languageModelTools as { toolReferenceName: string }[]).map((t) => t.toolReferenceName));
  const listed = [...agent.matchAll(/^\s+- (\S+)$/gm)].map((m) => m[1]);
  assert.ok(listed.length > 5);
  for (const tool of listed) {
    if (tool.includes("/")) {
      const [ext, name] = tool.split("/");
      assert.equal(ext, `${pkg.publisher}.${pkg.name}`);
      assert.ok(refs.has(name), `${name} is not a contributed tool`);
    } else {
      assert.ok(["read", "edit", "search", "todo"].includes(tool), tool);
    }
  }
  assert.deepEqual(pkg.contributes.chatAgents, [{ path: "./resources/ai/bml-developer.agent.md" }]);
});

test("the agent never saves or deploys, and every tool it names in its steps is in its tool list", () => {
  const agent = readFileSync(new URL("../../resources/ai/bml-developer.agent.md", import.meta.url), "utf8");
  assert.match(agent, /Save or deploy to the server/);
  for (const ref of new Set([...agent.matchAll(/`#(bml\w+)`/g)].map((m) => m[1]))) assert.match(agent, new RegExp(`/${ref}$`, "m"), ref);
});

test("the agent and its rules never send the model looking for the extension's own files", () => {
  const agent = readFileSync(new URL("../../resources/ai/bml-developer.agent.md", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  for (const [name, text] of [["agent", agent], ["rules", rules]]) {
    assert.doesNotMatch(text, /`bml\.instructions\.md`|`resources\/(ai|topics)\//, `${name} names a bundled file the model cannot reach from the workspace`);
  }
  assert.match(agent, /1\. \*\*Load the BML rules\.\*\* Call `#bmlRules`/);
  assert.ok(pkg.contributes.languageModelTools.some((t: { name: string; toolReferenceName: string }) => t.name === "argano_bml_get_rules" && t.toolReferenceName === "bmlRules"));
});

test("when an existing library already does the job, the agent and the rules say to point to it, not to create a wrapper", () => {
  const agent = readFileSync(new URL("../../resources/ai/bml-developer.agent.md", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  for (const [name, text] of [["agent", agent], ["rules", rules]]) {
    assert.match(text, /never create a (new )?(library|script)[^\n]*wrapper/i, `${name} must forbid wrapper libraries`);
    assert.match(text, /already (does|covers|exists)/i, `${name} must cover the already-exists case`);
  }
  assert.match(agent, /name the library[^\n]*signature/i);
  for (const [name, text] of [["agent", agent], ["rules", rules]]) {
    assert.match(text, /ask the user (first )?before (you )?chang(e|ing) (an existing|a shared) library/i, `${name} must ask before changing a shared library`);
    assert.match(text, /still (write|create)[^\n]*(requested|asked)/i, `${name} must keep writing the requested script that calls the library`);
  }
});

test("Cursor and Antigravity rules drop the VS Code tools bullet", () => {
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  assert.match(rules, /\*\*VS Code tools:\*\*/);
  assert.doesNotMatch(composeAiRules(rules, "", false, 3), /VS Code tools|#bmlAttribute|#bmlDocs|#bmlFunction/);
});
