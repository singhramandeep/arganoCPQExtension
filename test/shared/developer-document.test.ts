import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDocumentPrompt, codeOfSegments, developerDocumentPath, headingSlug, parseDocumentReply, renderDeveloperDocument, scriptFacts } from "../../src/shared/developer-document.ts";
import type { DeveloperDocument } from "../../src/shared/developer-document.ts";
import { createMetaTemplate } from "../../src/shared/meta.ts";

const CODE = `// Sums the open lines
total = 0.0;
rows = bmql("SELECT Rate FROM Rates WHERE Region = $region_t");

for line in transactionLine {
	if (line._part_number <> "") {
		total = total + util.netOf(line.price_l, "a|b");
	}
}
reply = urldata("https://x.example.com", "GET");
return string(total);
`;

const segment = (startLine: number, category: string, title: string, more: object = {}) => ({ startLine, category, title, whatItDoes: [`Does ${title}`], intent: ["Why"], edgeCases: ["Edge"], dependsOn: [], feedsInto: [], ...more });
const reply = (segments: unknown[], more: object = {}): string => JSON.stringify({ overview: "Adds up the lines.", returnFormat: "The total as text", segments, watchOuts: ["No timeout on `urldata`"], ...more });
const GOOD = reply([
  segment(1, "Initializations & State Flags", "Total", { feedsInto: [3] }),
  segment(3, "Data Table Lookups (BMQL)", "Rates", { dependsOn: [], feedsInto: [3, 99, 2] }),
  segment(5, "Loop & Line-Item Processing", "Add up", { dependsOn: [1, 2] }),
  segment(10, "output assembly & return formatting", "Reply"),
]);

function parsed(text = GOOD, code = CODE): DeveloperDocument {
  const result = parseDocumentReply(text, code);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.value;
}

test("every line of the script is in exactly one segment, unchanged", () => {
  const parts = codeOfSegments(parsed(), CODE);
  assert.equal(parts.length, 4);
  assert.equal(parts.flatMap((p) => p.lines).join("\n"), CODE.split("\n").join("\n"));
  assert.deepEqual(parts.map((p) => [p.from, p.to]), [[1, 2], [3, 3], [5, 9], [10, 11]], "blank lines at the ends are not counted");
  const late = parsed(reply([segment(4, "Loop & Line-Item Processing", "All")]));
  assert.equal(codeOfSegments(late, CODE)[0].from, 1, "code before the first segment belongs to it");
  assert.equal(codeOfSegments(parsed(GOOD, CODE.replace(/\n/g, "\r\n")), CODE.replace(/\n/g, "\r\n"))[0].lines[1], "total = 0.0;");
});

test("a reply that does not fit is refused with a reason the model can act on", () => {
  const error = (text: string): string => {
    const result = parseDocumentReply(text, CODE);
    return result.ok ? "" : result.error;
  };
  assert.match(error("no json"), /JSON/);
  assert.match(error(reply([])), /segments/);
  assert.match(error(reply([segment(1, "Magic", "x")])), /category "Magic"/);
  assert.match(error(reply([segment(5, "Loop & Line-Item Processing", "a"), segment(5, "Loop & Line-Item Processing", "b")])), /after the start of the one before/);
  assert.match(error(reply([segment(1, "Loop & Line-Item Processing", "a"), segment(400, "Loop & Line-Item Processing", "b")])), /12 lines/);
  assert.match(error(reply([segment(1, "Loop & Line-Item Processing", "a", { whatItDoes: ["1", "2", "3", "4", "5"], intent: ["6"], edgeCases: ["7"] })])), /at most 6/);
  assert.match(error(reply([segment(1, "Loop & Line-Item Processing", "a", { whatItDoes: [] })])), /whatItDoes/);
});

test("links to a segment that does not exist, or to itself, are dropped", () => {
  assert.deepEqual(parsed().segments[1].feedsInto, [3]);
});

test("scriptFacts lists what the code really uses", () => {
  const meta = { ...createMetaTemplate("commerce", "sum_c", "Sum"), returnType: "String", parameters: [{ name: "mode", type: "String" }] };
  const facts = scriptFacts({ code: `x = mode;\ny = region_t;\nz = _system_date;\n${CODE}`, meta });
  assert.deepEqual(facts.header, ["region_t"]);
  assert.deepEqual(facts.line, ["_part_number", "price_l"]);
  assert.deepEqual(facts.system, ["_system_date"]);
  assert.deepEqual(facts.tables, ["Rates (SELECT)"]);
  assert.deepEqual(facts.libraries, ["util.netOf"]);
  assert.deepEqual(facts.external, ["urldata"]);
  assert.deepEqual(facts.parameters, ["mode (String)"]);
  assert.equal(facts.returnType, "String");
});

test("an attribute that is only used inside a query is listed", () => {
  assert.deepEqual(scriptFacts({ code: CODE, meta: null }).header, ["region_t"]);
});

test("the document has working links, exact code and the tables", () => {
  const md = renderDeveloperDocument({ scriptName: "sum_c", document: parsed(), code: CODE, facts: scriptFacts({ code: CODE, meta: null }), model: "Test", date: "2026-12-24" });
  const slugs = new Set([...md.matchAll(/^#{2,3} (.+)$/gm)].map((m) => headingSlug(m[1])));
  const links = [...md.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(links.length > 8);
  for (const link of links) assert.ok(slugs.has(link), link);
  assert.match(md, /^# Developer document: sum_c/);
  assert.match(md, /## Executive overview[\s\S]*## Dependencies and touchpoints[\s\S]*## Segments[\s\S]*## Watch-outs and gotchas\n\n- No timeout/);
  assert.match(md, /```bml\nfor line in transactionLine \{\n\tif /);
  assert.match(md, /\*\*What it does:\*\* Does Add up/);
  assert.match(md, /\*\*Depends on:\*\* \[1\. [^\]]+\]\(#1-/);
  assert.match(md, /\*\*Feeds into:\*\* None/);
  assert.match(md, /\| Data tables queried \| `Rates \(SELECT\)` \|/);
});

test("no findings reads None identified, and code with a fence in it stays inside its block", () => {
  const code = 'x = "```";\nreturn x;';
  const md = renderDeveloperDocument({ scriptName: "s", document: parsed(reply([segment(1, "Output Assembly & Return Formatting", "All")], { watchOuts: [] }), code), code, facts: scriptFacts({ code, meta: null }), model: "Test", date: "2026-12-24" });
  assert.match(md, /None identified\./);
  assert.match(md, /````bml\nx = "```";\nreturn x;\n````/);
});

test("the prompt holds the numbered code and asks not to repeat secrets", () => {
  const prompt = buildDocumentPrompt({ scriptName: "sum_c", code: CODE, meta: null, diagnostics: [{ line: 3, message: "Region is not indexed" }] });
  assert.match(prompt, / {3}5\| for line in transactionLine/);
  assert.match(prompt, /line 3: Region is not indexed/);
  assert.match(prompt, /never write its value/i);
  assert.match(prompt, /Do not invent business context/);
});

test("documents are kept per process, outside metadata", () => {
  assert.equal(developerDocumentPath("C:/w/Acme/DEV", { process: "quote", varName: "sum_c" }), "C:/w/Acme/DEV/bml-developer-docs/quote/sum_c.md");
  assert.equal(developerDocumentPath("C:/w/Acme/DEV", { process: null, varName: "netOf" }), "C:/w/Acme/DEV/bml-developer-docs/netOf.md");
});

test("a segment never starts inside a statement or a block comment, and is never blank", () => {
  const code = "/* a\n b */\nx = max(1,\n\t2);\n\n\nfor line in transactionLine {\n\tprint(x);\n}\n";
  const starts = (...lines: number[]) => {
    const result = parseDocumentReply(reply(lines.map((n) => segment(n, "Loop & Line-Item Processing", `s${n}`))), code);
    return result.ok ? result.value.segments.map((s) => s.startLine) : result.error;
  };
  assert.deepEqual(starts(1, 4, 7), [1, 3, 7], "moved up to the start of the call");
  assert.match(String(starts(1, 2)), /start of a statement or comment/);
  assert.match(String(starts(1, 5, 7)), /only blank lines/);
  assert.deepEqual(starts(1, 8), [1, 8], "a long loop may be split between statements");
});

test("spaces at the end of a line stay, and text from the model cannot break the page", () => {
  const code = "a = 1;   \nreturn a;  ";
  const document = parsed(reply([segment(1, "Initializations & State Flags", "The <b>_x_</b> flag")], { overview: "# Big" }), code);
  const md = renderDeveloperDocument({ scriptName: "s", document, code, facts: scriptFacts({ code, meta: null }), model: "Test", date: "2026-12-24" });
  assert.ok(md.includes("```bml\na = 1;   \nreturn a;  \n```"));
  assert.ok(md.includes("\n\\# Big\n"));
  assert.ok(md.includes("### 1. Initializations & State Flags: The \\<b\\>\\_x\\_\\</b\\> flag"));
  assert.ok(md.includes("(#1-initializations--state-flags-the-b_x_b-flag)"));
});

test("with the attributes loaded, a name that is no attribute is not listed", () => {
  const known = { mainDoc: new Set(["price_t"]), subDoc: new Set<string>(), system: new Set(["_user_login"]) };
  const facts = scriptFacts({ code: "return price_t + typoVar + _user_login;", meta: null, known });
  assert.deepEqual([facts.header, facts.system], [["price_t"], ["_user_login"]]);
});
