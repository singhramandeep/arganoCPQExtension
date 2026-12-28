import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDocumentPrompt, documentConsentText, isDocumentOf, parseDocumentReply, renderDeveloperDocument, scriptFacts } from "../../src/shared/developer-document.ts";
import { chooseCalls, linesAround, prose } from "../../src/shared/document-libraries.ts";
import type { CalledLibrary } from "../../src/shared/document-libraries.ts";

const CODE = "total = util.round2(price);\nreturn string(total);";
const round2: CalledLibrary = {
  name: "util.round2",
  isHere: true,
  meta: { description: "Rounds.", parameters: [{ name: "value", type: "Float" }], returnType: "Float" },
  summary: "Rounds a value.",
  code: "return round(value, 2);",
  calls: ["util.log"],
  documentHref: "round2.md",
};
const gone: CalledLibrary = { ...round2, name: "util.gone", isHere: false, meta: null, summary: null, code: null, calls: [], documentHref: null };
const NOTE = { name: "util.round2", whatItDoes: "Rounds to two places.", howItIsUsed: "For the total.", parameters: [{ name: "value", meaning: "The number | amount" }] };
const reply = (more: object): string =>
  JSON.stringify({ overview: "Total.", returnFormat: "Text", segments: [{ startLine: 1, category: "Output Assembly & Return Formatting", title: "All", whatItDoes: ["Adds."] }], watchOuts: [], ...more });
const base = { scriptName: "sum", code: CODE, meta: null, diagnostics: [] };
const facts = scriptFacts({ code: CODE, meta: null });

function documentOf(more: object, question: Parameters<typeof parseDocumentReply>[2]) {
  const parsed = parseDocumentReply(reply(more), CODE, question);
  return parsed.ok ? parsed.value : assert.fail(parsed.error);
}
const render = (input: Partial<Parameters<typeof renderDeveloperDocument>[0]>): string =>
  renderDeveloperDocument({ scriptName: "sum", document: documentOf({}, undefined), code: CODE, facts, model: "Test", date: "2026-12-29", ...input });

test("the model gets the code of a library only when the user sends it", () => {
  const withCode = buildDocumentPrompt({ ...base, question: { libraries: [round2, gone], wantsExample: false } });
  assert.match(withCode, /### util\.round2\nDescription: Rounds\.\nParameters: value \(Float\)\nReturns: Float\nSummary: Rounds a value\.\nCode:\nreturn round\(value, 2\);/);
  assert.doesNotMatch(withCode, /util\.gone/);
  const without = buildDocumentPrompt({ ...base, question: { libraries: [{ ...round2, code: null }], wantsExample: false } });
  assert.doesNotMatch(without, /return round/);
  assert.match(without, /Its code is not given/);
  assert.doesNotMatch(buildDocumentPrompt(base), /"libraries"|"example"/);
  assert.match(documentConsentText("sum", 2, 100, [round2, gone]), /its -meta\.json and the code of util\.round2 to an AI model/);
  assert.match(documentConsentText("sum", 2, 100, [{ ...round2, code: null }]), /and the description, parameters and summary of util\.round2 to/);
});

test("each library has its own part, and one that is not on this computer is only named", () => {
  const libraries = [round2, gone];
  const markdown = render({ document: documentOf({ libraries: [NOTE] }, { libraries, wantsExample: false }), libraries });
  assert.match(markdown, /- \[Libraries used\]\(#libraries-used\)/);
  assert.match(markdown, /### util\.round2\n\nRounds to two places\.[\s\S]*\| value \| Float \| The number \\\| amount \|[\s\S]*\*\*Returns:\*\* Float[\s\S]*For the total\.[\s\S]*`util\.log`[\s\S]*\(round2\.md\)/);
  assert.match(markdown, /### util\.gone\n\nThis library is not on this computer/);
  assert.equal(isDocumentOf(markdown, CODE), true);
});

test("a reply without a library that must be explained goes back to the model", () => {
  const parsed = parseDocumentReply(reply({ libraries: [] }), CODE, { libraries: [round2], wantsExample: false });
  assert.match(parsed.ok ? "" : parsed.error, /entry for util\.round2/);
  assert.match(((p) => (p.ok ? "" : p.error))(parseDocumentReply(reply({}), CODE, { libraries: [], wantsExample: true })), /"example"/);
});

test("the document of a library shows real calls, and they are no part of its own code", () => {
  const usage = { name: "util.sum", meta: { parameters: [{ name: "a", type: "Integer" }] }, users: 2, hidden: 0, areRulesMissing: true, calls: [{ name: "Check [x]", location: "Commerce > Quotes", href: "../a.bml", lines: ["x = util.sum(1);"], from: 7 }] };
  const markdown = render({ usage });
  assert.match(markdown, /## How to use it\n\n```bml example\nutil\.sum\(a\)\n```\n\n2 scripts on this computer call this library\. Examples from your code:\n\n\*\*\[Check \\\[x\\\]\]\(\.\.\/a\.bml\)\*\*, Commerce \\> Quotes, line 7\n\n```bml example\nx = util\.sum\(1\);\n```/);
  assert.match(markdown, /Rules and actions are not counted here/);
  assert.equal(isDocumentOf(markdown, CODE), true, "the examples are not taken for the script");
});

test("a library that nothing calls gets one example that says it is made up", () => {
  const usage = { name: "util.sum", meta: null, users: 0, hidden: 0, areRulesMissing: false, calls: [] };
  const markdown = render({ usage, document: documentOf({ example: { code: "x = util.sum(1);", explanation: "Adds one." } }, { libraries: [], wantsExample: true }) });
  assert.match(markdown, /util\.sum\(\.\.\.\)/, "without a Meta file the parameters are not known");
  const other = render({ usage: { ...usage, hidden: 1 } });
  assert.match(other, /No script of the selected processes calls this library\.\n\n_1 script of processes that are not selected calls it too and is not shown\._/);
  assert.match(markdown, /No other script on this computer calls this library\.\n\n\*\*Example, not from your code\*\*\n\n```bml example\nx = util\.sum\(1\);\n```\n\nAdds one\./);
});

test("at most five calls are shown, of as many scripts as possible", () => {
  const users = [{ id: "a", lines: [1, 5, 9] }, { id: "b", lines: [2] }, { id: "c", lines: [3, 4, 6] }];
  assert.deepEqual(chooseCalls(users).map(({ user, line }) => `${user.id}${line}`), ["a1", "b2", "c3", "a5", "c4"]);
  assert.deepEqual(linesAround("a\n\nb\ncall\nc\n", 4), { from: 3, lines: ["b", "call", "c"] });
  assert.equal(linesAround("a", 4), null);
});

test("text of a model cannot bring a picture, a link or HTML into the document", () => {
  assert.equal(prose("![x](https://example.com/p.png) <img src=x>\n**bold** `a[0] < b`"), "!\\[x\\](https://example.com/p.png) \\<img src=x\\> **bold** `a[0] < b`");
});
