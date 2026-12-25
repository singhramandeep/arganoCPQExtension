// Debug prints: which prints can run (DEBUG Print Switch), and the setting that has the AI write them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aiSettingsReport, composeAiRules } from "../../src/shared/ai-knowledge.ts";
import { buildClaudeSkill, toolReferenceMap } from "../../src/shared/claude-setup.ts";
import { commentAllPrintStatements } from "../../src/shared/code-transforms.ts";
import { calculateComplexity } from "../../src/shared/complexity.ts";
import { activePrints } from "../../src/shared/debug-prints.ts";
import { createCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { parse } from "../../src/shared/parser.ts";
import { buildRegeneratePrompt } from "../../src/shared/regenerate-code.ts";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const rules = read("resources/ai/bml.instructions.md");
const pkg = JSON.parse(read("package.json"));
const active = (code: string): number => {
  const { program, diagnostics } = parse(code);
  assert.deepEqual(diagnostics, [], code);
  return activePrints(program).length;
};

test("a print behind a switch that is off is not active", () => {
  assert.equal(active('DEBUG_PRINT = false;\nif (DEBUG_PRINT) {\n\tprint("a");\n\tfor x in y {\n\t\tprint(x);\n\t}\n}'), 0);
  assert.equal(active('DEBUG = false;\nif (DEBUG and total > 3) { print("a"); }\nif (DEBUG == true) { print("b"); }'), 0);
});

test("a bare print, one behind a switch that is on, and one in another branch are active", () => {
  assert.equal(active('print("a");'), 1);
  assert.equal(active('DEBUG_PRINT = true;\nif (DEBUG_PRINT) { print("a"); }'), 1);
  assert.equal(active('DEBUG_PRINT = false;\nif (DEBUG_PRINT) { print("a"); } elif (x > 1) { print("b"); } else { print("c"); }'), 2);
  assert.equal(active('DEBUG_PRINT = false;\nif (DEBUG_PRINT or x > 1) { print("a"); }'), 1);
});

test("only a local debug variable that is never anything but false counts as off", () => {
  assert.equal(active('DEBUG_PRINT = false;\nif (x > 1) { DEBUG_PRINT = true; }\nif (DEBUG_PRINT) { print("a"); }'), 1);
  assert.equal(active('isDebug = globaldictget("pricingDebug") == "Y";\nif (isDebug) { print("a"); }'), 1);
  assert.equal(active('hasLines = false;\nif (hasLines) { print("a"); }'), 1);
  assert.equal(active('if (DEBUG_PRINT) { print("a"); }'), 1);
});

test("a parameter that is read before it is set, or a loop variable, is not a switch that is off", () => {
  assert.equal(active('if (DEBUG_PRINT) { print("a"); }\nDEBUG_PRINT = false;'), 1);
  assert.equal(active('debugFlag = false;\nfor debugFlag in flags { if (debugFlag) { print("a"); } }'), 1);
  assert.equal(active('DEBUG = false;\nisDebug = false;\nif (DEBUG or isDebug) { print("a"); }'), 0);
});

test("Comment All print Statements leaves prints behind a switch that is off alone", () => {
  const code = 'DEBUG_PRINT = false;\nif (DEBUG_PRINT) {\n\tprint("quiet");\n}\nprint("loud");\n';
  const { text, count } = commentAllPrintStatements(code);
  assert.equal(count, 1);
  assert.match(text, /^\tprint\("quiet"\);$/m);
  assert.match(text, /^\/\/ print\("loud"\);$/m);
});

test("debug blocks that are off do not make a script count as complex", () => {
  const code = "for a in b {\n\tif (a > 1) {\n\t\tx = 1;\n\t}\n}\n";
  const plain = calculateComplexity(parse(code).program, code);
  const logged = code.replace("x = 1;", 'x = 1;\n\t\tif (DEBUG_PRINT) {\n\t\t\tprint("x");\n\t\t}');
  const source = `DEBUG_PRINT = false;\n${logged}`;
  const withPrints = calculateComplexity(parse(source).program, source);
  assert.deepEqual([withPrints.cyclomaticComplexity, withPrints.maxNestingDepth, withPrints.lineCount], [plain.cyclomaticComplexity, plain.maxNestingDepth, plain.lineCount + 1]);
});

test("the rules ask for debug prints in new scripts, and in existing ones only on request", () => {
  assert.match(rules, /\*\*Debug prints in new scripts:\*\*[^\n]*`DEBUG_PRINT = false;`/);
  assert.match(rules, /\*\*Debug prints on request:\*\*[^\n]*`DEBUG_PRINT = true;`[^\n]*before deploying/);
  assert.match(rules, /`#bmlSettings`[^\n]*`debugPrints`/);
});

test("switched off, new scripts get no prints but a request in chat still works, in every IDE", () => {
  for (const keepToolNotes of [false, true]) {
    const text = composeAiRules(rules, "", false, 3, keepToolNotes, "", 7, false);
    assert.match(text, /\*\*No debug prints in new scripts\*\*/);
    assert.doesNotMatch(text, /\*\*Debug prints in new scripts:\*\*/);
    assert.match(text, /\*\*Debug prints on request:\*\*/);
  }
});

test("Cursor and Antigravity get no tool note; Claude Code gets the MCP tool name", () => {
  assert.doesNotMatch(composeAiRules(rules, "", false), /#bmlSettings|`debugPrints` value/);
  const skill = buildClaudeSkill("C:\\ext", composeAiRules(rules, "", false, 3, true), toolReferenceMap(pkg));
  assert.match(skill, /mcp__argano-bml__argano_bml_get_settings[^\n]*`debugPrints`/);
});

test("the setting is on by default, reaches the settings tool, and a change rewrites the rule files", () => {
  assert.equal(pkg.contributes.configuration.properties["argano.bml.ai.debugPrints"].default, true);
  assert.equal(JSON.parse(aiSettingsReport(3, true)).debugPrints, true);
  assert.equal(JSON.parse(aiSettingsReport(3, true, "", 7, false)).debugPrints, false);
  const tool = pkg.contributes.languageModelTools.find((t: { name: string }) => t.name === "argano_bml_get_settings");
  assert.match(tool.modelDescription, /debugPrints/);
  assert.match(tool.userDescription, /debug print/i);
  for (const file of ["src/client/ai-setup.ts", "src/client/claude-code.ts"]) assert.match(read(file), /argano\.bml\.ai\.debugPrints/);
});

const SAMPLE = "/ws/acme/dev/commerceAndDocuments/processDefinition/proc/transaction/libraries/sample_c/sample_c.bml";
const catalog = createCatalog(JSON.parse(read("resources/catalog.json")), JSON.parse(read("resources/arity-observed.json")));
const problems = (code: string) => {
  const index = new WorkspaceIndex();
  index.upsertFile(SAMPLE, code);
  const meta = { name: "sample_c", variableName: "sample_c", description: "", libraryFunctions: [], returnType: "String", parameters: [], mainDocAttributes: [], subDocAttributes: ["_document_number", "_part_number"], systemAttributes: ["_system_buyside_id"] };
  index.upsertFile(SAMPLE.replace(/\.bml$/, "-meta.json"), JSON.stringify(meta));
  return diagnose({ path: SAMPLE, index, catalog, options: DEFAULT_OPTIONS });
};
const collected = (code: string) => problems(code).filter((d) => d.code === "debug-text-collected");

test("the editor reports nothing for the full examples in the debugging guide", () => {
  const examples = [...read("resources/topics/31-debug-performance.md").matchAll(/```bml\r?\n(DEBUG_PRINT = false;[\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(examples.length, 2);
  for (const code of examples) assert.deepEqual(problems(code).map((d) => d.message), []);
  assert.match(examples[1], /print\([^\n]*requestText[\s\S]*urldata\(/);
  assert.match(examples[1], /print\([^\n]*\r?\n\t*\}\r?\n\t*throwerror\(/);
});

test("debug text collected in a string builder and printed later is a warning", () => {
  const trace = 'DEBUG_PRINT = false;\ntrace = stringbuilder();\nfor line in transactionLine {\n\tsbappend(trace, "line=", line._document_number);\n}\n';
  const [found, ...rest] = collected(`${trace}if (DEBUG_PRINT) {\n\tprint(sbtostring(trace));\n}\nreturn "";\n`);
  assert.equal(rest.length, 0);
  assert.equal(found.severity, "warning");
  assert.match(found.message, /'trace'.*throwerror/);
  assert.equal(collected(`${trace}traceText = sbtostring(trace);\nif (DEBUG_PRINT) {\n\tprint(traceText);\n}\nreturn "";\n`).length, 1);
});

test("a string builder with another use, or one made inside a debug block, is not reported", () => {
  const head = 'DEBUG_PRINT = false;\nresult = stringbuilder();\nsbappend(result, "a", "b");\n';
  assert.deepEqual(collected(`${head}if (DEBUG_PRINT) {\n\tprint(sbtostring(result));\n}\nreturn sbtostring(result);\n`), []);
  assert.deepEqual(collected(`${head}text = sbtostring(result);\nif (DEBUG_PRINT) {\n\tprint(text);\n}\nreturn text;\n`), []);
  assert.deepEqual(collected(`${head}return "";\n`), []);
  assert.deepEqual(collected(`${head}filter = sbtostring(result);\nif (DEBUG_PRINT) {\n\tprint(filter);\n}\nrows = bmql("SELECT A FROM T WHERE B = $filter");\nreturn "";\n`), []);
  assert.deepEqual(collected('DEBUG_PRINT = false;\nif (DEBUG_PRINT) {\n\tnames = stringbuilder();\n\tsbappend(names, "a");\n\tprint(sbtostring(names));\n}\nreturn "";\n'), []);
});

test("guarding the collecting does not help, and a check on the text is not another use", () => {
  const guarded = 'DEBUG_PRINT = false;\nif (DEBUG_PRINT) {\n\ttrace = stringbuilder();\n}\nif (DEBUG_PRINT) {\n\tsbappend(trace, "a", "b");\n}\nif (DEBUG_PRINT) {\n\tprint(sbtostring(trace));\n}\nreturn "";\n';
  assert.equal(collected(guarded).length, 1);
  const checked = 'DEBUG_PRINT = false;\ntrace = stringbuilder();\nsbappend(trace, "a", "b");\ntext = sbtostring(trace);\nif (DEBUG_PRINT and text <> "") {\n\tprint(text);\n}\nreturn "";\n';
  assert.equal(collected(checked).length, 1);
  assert.equal(collected(checked.replace('text <> ""', "len(sbtostring(trace)) > 0")).length, 1);
});

test("a script that prints its output without a debug switch is not told it collects debug text", () => {
  const out = 'out = stringbuilder();\nsbappend(out, "a", "b");\nprint(sbtostring(out));\nreturn "";\n';
  assert.deepEqual(collected(out), []);
  assert.equal(collected(out.replaceAll("out", "debugTrace")).length, 1);
});

test("with the setting off, no rule asks for prints without a condition", () => {
  const off = composeAiRules(rules, "", false, 3, true, "", 7, false);
  assert.match(off, /No debug prints in new scripts/);
  assert.match(off, /Print directly, where it happens:\*\* when you write debug prints/);
});

test("no bundled example collects debug text", () => {
  const { examples } = JSON.parse(read("resources/examples.json")) as { examples: { code: string }[] };
  for (const e of examples) assert.deepEqual(collected(e.code), [], e.code.slice(0, 200));
});

test("the rules ask for direct prints, the request before a call, and a print before throwerror", () => {
  assert.match(rules, /Debug prints in new scripts:[^\n]*`throwerror`[^\n]*`urldata`[^\n]*`Error-Message`/);
  assert.match(rules, /Print directly[^\n]*string builder[^\n]*debug-text-collected/);
  assert.match(rules, /never `\+` \(except inside `print`; debug messages are printed directly/);
});

test("Regenerate Code keeps the prints of a script and adds none", () => {
  assert.match(buildRegeneratePrompt({ fileName: "a", code: "return 1;" }), /Keep existing `print`[^\n]*add no new ones/);
});

test("the example in the debugging guide parses and has no active print", () => {
  const guide = read("resources/topics/31-debug-performance.md");
  const blocks = [...guide.matchAll(/```bml\r?\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes("print("));
  assert.ok(blocks.length >= 2);
  for (const block of blocks) assert.equal(active(block), 0);
  assert.doesNotMatch(read("resources/bml.snippets.json"), /IS_DEBUG/);
  assert.doesNotMatch(guide, /\bDEBUG\b(?! Print)/);
});
