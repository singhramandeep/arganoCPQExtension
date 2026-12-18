import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeAiRules } from "../../src/shared/ai-knowledge.ts";
import { convertStringConcatAt } from "../../src/shared/code-transforms.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { buildIndex, catalog, metaJson, utilPath } from "../helpers/script.ts";

const CODE = "string-concat-append";
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

function codesFor(code: string): string[] {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).map((d) => d.code);
}

// The shape Copilot wrote: a list built with `x = x + ", ..."` in if/else branches, no loop.
const BRANCHES = `missingFields = "";
missingPrice = true;
missingCost = true;
if (missingPrice) {
	if (missingFields == "") {
		missingFields = "unit price";
	} else {
		missingFields = missingFields + ", unit price";
	}
}
if (missingCost) {
	if (missingFields == "") {
		missingFields = "unit cost";
	} else {
		missingFields = missingFields + ", unit cost";
	}
}
return missingFields;
`;

test("a string appended to itself outside a loop is flagged once per append", () => {
  assert.equal(codesFor(BRANCHES).filter((c) => c === CODE).length, 2);
});

test("an append inside a loop keeps its own rule and is not flagged twice", () => {
  const code = 'r = "";\nfor x in split("a,b", ",") {\n\tr = r + x;\n}\nreturn r;\n';
  const codes = codesFor(code);
  assert.ok(codes.includes("string-concat-in-loop"));
  assert.ok(!codes.includes(CODE));
});

test("numeric totals and one-off concatenations are not flagged", () => {
  assert.ok(!codesFor("count = 0;\ncount = count + 1;\nreturn string(count);\n").includes(CODE));
  assert.ok(!codesFor('a = "x";\nb = a + "-y";\nreturn b;\n').includes(CODE));
});

test("the warning offers the stringbuilder quick fix", () => {
  const fixes = quickFixesFor({ code: CODE, severity: "warning", message: "m", start: 5, end: 40, data: { start: "5", end: "40", target: "out" } }, "/a.bml");
  assert.equal(fixes.length, 1);
  assert.match(fixes[0].title, /stringbuilder/i);
});

test("converting the flagged append leaves no warning behind", () => {
  const first = BRANCHES.indexOf("missingFields = missingFields");
  const once = convertStringConcatAt(BRANCHES, first);
  assert.ok(once !== null && once.includes("stringbuilder()"));
  const twice = convertStringConcatAt(once!, once!.indexOf("missingFields = missingFields"));
  assert.ok(twice !== null && !codesFor(twice).includes(CODE));
});

test("the AI rules require a string builder for any string of two or more parts, in a loop or not", () => {
  const rules = read("resources/ai/bml.instructions.md");
  assert.match(rules, /two or more parts/i);
  assert.match(rules, /whether or not it is in a loop|loop or not/i);
  assert.match(composeAiRules(rules, "", false, 3, false), /two or more parts/i);
  const topic = read("resources/topics/21-strings-split-join.md");
  assert.doesNotMatch(topic, /`\+` is fine for one short expression/);
});

test("the BML Developer agent is told to fix the new warning", () => {
  const agent = read("resources/ai/bml-developer.agent.md");
  assert.match(agent, /string-concat-append/);
});
