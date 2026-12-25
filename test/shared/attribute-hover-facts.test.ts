// The facts of an attribute hover: required, last modified, menu options and the matching `_t` / `_l` attribute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { HOVER_COMMANDS } from "../../src/shared/features/hover-commands.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const SCRIPT = `${ENV}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc.bml`;
const ATTRIBUTES = `${ENV}/metadata/oraclecpqo/attributes.json`;

type Raw = Record<string, unknown> & { variableName: string };
interface Files {
  header?: Raw[];
  line?: Raw[];
  otherProcess?: { header?: Raw[]; line?: Raw[] };
}

/** As a version before `required` saved it. */
const saved = (attributes: Raw[] = []) => attributes.map((a) => ({ label: "", description: "", userDefault: null, type: "Text", usageType: "General", dateModified: null, ...a }));
const file = (processVarName: string, header?: Raw[], line?: Raw[]) =>
  JSON.stringify({ processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: saved(header), transactionLine: saved(line) });

function contextFor(code: string, { header, line, otherProcess }: Files) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  index.upsertFile(ATTRIBUTES, file("oraclecpqo", header, line));
  if (otherProcess !== undefined) index.upsertFile(`${ENV}/metadata/renewals/attributes.json`, file("renewals", otherProcess.header, otherProcess.line));
  index.upsertFile(SCRIPT, code);
  const ctx = createScriptContext({ path: SCRIPT, index, catalog, options: DEFAULT_OPTIONS });
  assert.ok(ctx !== undefined);
  return ctx;
}

const hover = (code: string, word: string, files: Files): string => hoverAt(contextFor(code, files), code.indexOf(word) + 1)?.markdown ?? "";
const headerHover = (attribute: Raw): string => hover(`return ${attribute.variableName};\n`, attribute.variableName, { header: [attribute] });

/** The command links of a hover with their arguments. */
function links(markdown: string): { text: string; command: string; args: unknown[] }[] {
  return [...markdown.matchAll(/\[([^\]]+)\]\(command:([\w.]+)\?([^)]*)\)/g)].map(([, text, command, args]) => ({ text, command, args: JSON.parse(decodeURIComponent(args)) as unknown[] }));
}

/** The links about the attribute itself, without the one to the Attributes panel that every hover ends with. */
const factLinks = (markdown: string) => links(markdown).filter((l) => l.command !== "argano.bml.openAttributesPanel");

const options = (count: number) => Array.from({ length: count }, (_, i) => ({ value: `V${i + 1}`, displayText: `Label ${i + 1}` }));

test("Required is shown only when it is true", () => {
  assert.match(headerHover({ variableName: "status_t", required: true }), /^- \*\*Required\*\*: Yes$/m);
  assert.doesNotMatch(headerHover({ variableName: "status_t", required: false }), /Required/);
  assert.doesNotMatch(headerHover({ variableName: "status_t" }), /Required/);
});

test("Last modified is shown when it is known", () => {
  assert.match(headerHover({ variableName: "status_t", dateModified: "2026-03-09" }), /^- \*\*Last Modified\*\*: 2026-03-09$/m);
  assert.doesNotMatch(headerHover({ variableName: "status_t" }), /Modified/);
  assert.doesNotMatch(headerHover({ variableName: "status_t", dateModified: "" }), /Modified/);
});

test("menu options show the value first, then the label when it differs", () => {
  const md = headerHover({
    variableName: "status_t",
    type: "Menu",
    menuItems: [{ value: "APPR", displayText: "Approved [final]" }, { value: "Draft", displayText: "Draft" }, { value: "", displayText: "None" }],
  });
  assert.ok(md.includes('**Menu options**\n\n- `APPR`: Approved \\[final\\]\n- `Draft`\n- `""`: None'), md);
});

test("at most 10 menu options are shown, then the number of the others as a link to the saved attribute", () => {
  assert.doesNotMatch(headerHover({ variableName: "size_t", type: "Menu", menuItems: options(10) }), /more/);
  const md = headerHover({ variableName: "size_t", type: "Menu", menuItems: options(13) });
  assert.match(md, /`V10`: Label 10/);
  assert.doesNotMatch(md, /V11/);
  assert.deepEqual(factLinks(md), [{ text: "and 3 more", command: "argano.bml.openSavedAttribute", args: [{ path: ATTRIBUTES, name: "size_t", scope: "mainDocAttributes" }] }]);
});

test("the link to the saved attribute uses the name in attributes.json", () => {
  const md = hover("return _transaction_size_t;\n", "_transaction_size_t", { header: [{ variableName: "_size_t", type: "Menu", menuItems: options(11) }] });
  assert.deepEqual(links(md)[0]?.args, [{ path: ATTRIBUTES, name: "_size_t", scope: "mainDocAttributes" }]);
});

test("a menu attribute whose options were never fetched links to Fetch Commerce Attribute Details for the script", () => {
  assert.deepEqual(factLinks(headerHover({ variableName: "status_t", type: "Menu" })), [
    { text: "Fetch Commerce Attribute Details", command: "argano.bml.fetchAttributeDetails", args: [{ scriptPath: SCRIPT }] },
  ]);
  assert.doesNotMatch(headerHover({ variableName: "status_t", type: "Text" }), /Menu options|fetchAttributeDetails/);
  assert.doesNotMatch(headerHover({ variableName: "status_t", type: "Menu", menuItems: [] }), /Menu options|fetchAttributeDetails/, "fetched, and CPQ has none");
});

test("the hover shows the User Description instead of the description from CPQ, and links to the attribute in the panel", () => {
  const ctx = contextFor("return size_t;\n", { header: [{ variableName: "size_t", description: "From CPQ" }] });
  const shown = () => hoverAt(ctx, 8)?.markdown ?? "";
  assert.match(shown(), /From CPQ/);
  ctx.index.upsertFile(`${ENV}/metadata/oraclecpqo/attribute-notes.json`, JSON.stringify({ header: { attributes: { size_t: { userDescription: "Mine [1]" } } } }));
  assert.match(shown(), /Mine \\\[1\\\]/);
  assert.doesNotMatch(shown(), /From CPQ/);
  assert.deepEqual(links(shown()).at(-1), { text: "Show in Attributes panel", command: "argano.bml.openAttributesPanel", args: [{ scriptPath: SCRIPT, processVarName: "oraclecpqo", scope: "mainDocAttributes", name: "size_t" }] });
});

test("VS Code trusts every command that these hovers link to", () => {
  const all = [headerHover({ variableName: "a_t", type: "Menu" }), headerHover({ variableName: "a_t", type: "Menu", menuItems: options(11) })].flatMap(links);
  assert.equal(all.length, 4);
  for (const { command } of all) assert.ok(HOVER_COMMANDS.includes(command), command);
});

const LOOP = "for line in transactionLine { x = line.netPrice_l; }\nreturn netPrice_t;\n";

test("a header attribute ending in _t and a line attribute ending in _l name each other", () => {
  const files = { header: [{ variableName: "netPrice_t" }], line: [{ variableName: "netPrice_l" }] };
  assert.match(hover(LOOP, "netPrice_t", files), /^- \*\*Matching line attribute\*\*: `netPrice_l`$/m);
  assert.match(hover(LOOP, "netPrice_l", files), /^- \*\*Matching header attribute\*\*: `netPrice_t`$/m);
});

test("names are matched as BML names", () => {
  const line = [{ variableName: "_city_l" }, { variableName: "_transaction_city_l" }];
  const md = hover("return _transaction_city_t;\n", "_transaction_city_t", { header: [{ variableName: "_city_t" }], line });
  assert.match(md, /Matching line attribute\*\*: `_transaction_city_l`/);
});

test("near matches, the same document and other processes never count as a match", () => {
  const near: Files[] = [
    { header: [{ variableName: "netPrice_t" }], line: [{ variableName: "netprice_l" }, { variableName: "netPrice1_l" }, { variableName: "netPrice" }, { variableName: "netPrice_L" }] },
    { header: [{ variableName: "netPrice_t" }, { variableName: "netPrice_l" }] },
    { header: [{ variableName: "netPrice_t" }], otherProcess: { line: [{ variableName: "netPrice_l" }] } },
  ];
  for (const files of near) {
    const md = hover("return netPrice_t;\n", "netPrice_t", files);
    assert.match(md, /Header attribute/);
    assert.doesNotMatch(md, /Matching/);
  }
});

test("the hover inside a return string shows the same facts", () => {
  const files = { header: [{ variableName: "size_t", type: "Menu", required: true, dateModified: "2026-03-09", menuItems: options(11) }], line: [{ variableName: "size_l" }] };
  const inString = hover('return "1~size_t~V1|";\n', "size_t", files);
  for (const fact of [/\*\*Required\*\*: Yes/, /\*\*Last Modified\*\*: 2026-03-09/, /`V1`: Label 1/, /\[and 1 more\]/, /Matching line attribute\*\*: `size_l`/]) assert.match(inString, fact);
});

test("completion shows Required and Last modified, without links", () => {
  const code = "x = si";
  const files = { header: [{ variableName: "size_t", type: "Menu", required: true, dateModified: "2026-03-09", menuItems: options(11) }, { variableName: "side_t", type: "Menu" }] };
  const items = completionsAt(contextFor(code, files), code.length);
  const documentation = items.find((i) => i.label === "size_t")?.documentation ?? "";
  assert.match(documentation, /\*\*Required\*\*: Yes/);
  assert.match(documentation, /\*\*Last Modified\*\*: 2026-03-09/);
  for (const name of ["size_t", "side_t"]) assert.doesNotMatch(items.find((i) => i.label === name)?.documentation ?? "command:", /command:|\]\(/);
});
