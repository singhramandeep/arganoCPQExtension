// Looping directly over a JsonArray, which BML does not allow: the check, its Quick Fix and the texts the AI reads.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { lookupBmlFunction, searchBmlTopics } from "../../src/shared/ai-knowledge.ts";
import { createCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { convertJsonArrayLoop } from "../../src/shared/json-array-loops.ts";
import { createMetaTemplate, serializeMeta } from "../../src/shared/meta.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { parse } from "../../src/shared/parser.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const catalog = createCatalog(JSON.parse(read("resources/catalog.json")));
const PATH = "/ws/acme/dev/developerTools/bmlLibrary/sample/sample.bml";
const CODE = "json-array-loop";

function loops(code: string, parameters: { name: string; type: string }[] = []) {
  const index = new WorkspaceIndex();
  index.upsertFile(PATH, code);
  index.upsertFile(PATH.replace(/\.bml$/, "-meta.json"), serializeMeta({ ...createMetaTemplate("util", "sample", "sample"), parameters }));
  return diagnose({ path: PATH, index, catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code === CODE);
}

test("a direct loop over a JSON array is an error, whichever function made the array", () => {
  for (const made of ["jsonarray(text)", 'jsonget(body, "lines", "jsonarray")', 'jsonarrayget(rows, 0, "jsonarray")', 'jsonpathgetsingle(body, "$.lines", "jsonarray")', 'jsonpathgetmultiple(body, "$..id")', "jsonarraycopy(rows)"]) {
    const found = loops(`items = ${made};\nfor item in items {\n\tx = item;\n}\nreturn "";\n`);
    assert.equal(found.length, 1, made);
    assert.equal(found[0].severity, "error");
    assert.match(found[0].message, /range\(jsonarraysize\(items\)\).*jsonarrayget/);
  }
  assert.equal(loops('for item in jsonarray(text) {\n\tx = item;\n}\nreturn "";\n').length, 1);
});

test("an array that starts empty and is filled from a response is still found, and so is a parameter", () => {
  assert.equal(loops('rows = jsonarray();\nrows = jsonget(body, "lines", "jsonarray");\nfor row in rows {\n\tx = row;\n}\nreturn "";\n').length, 1);
  assert.equal(loops('for row in rows {\n\tx = row;\n}\nreturn "";\n', [{ name: "rows", type: "JsonArray" }]).length, 1);
});

test("loops that work, or whose type is not certain, are left alone", () => {
  for (const code of [
    "for i in range(jsonarraysize(items)) {\n\tx = i;\n}",
    'parts = split(text, ",");\nfor part in parts {\n\tx = part;\n}',
    'rows = bmql("SELECT A FROM T");\nfor row in rows {\n\tx = get(row, "A");\n}',
    "for row in rows {\n\tx = row;\n}",
    'x = jsonget(body, "lines");\nfor y in x {\n\tz = y;\n}',
    'rows = jsonarray();\nif (a == 1) {\n\trows = split(text, ",");\n}\nfor row in rows {\n\tx = row;\n}',
  ]) assert.deepEqual(loops(`${code}\nreturn "";\n`), [], code);
});

test("the Quick Fix rewrites the loop and the result has no such error", () => {
  const code = 'items = jsonget(body, "lines", "jsonarray");\r\nif (a == 1) {\r\n\tfor item in items {\r\n\t\thold = jsonget(item, "hold", "boolean", false);\r\n\t}\r\n}\r\nreturn "";\r\n';
  const [found] = loops(code);
  const [fix] = quickFixesFor(found, PATH);
  assert.equal(fix.command, "argano.bml.convertJsonArrayLoop");
  const fixed = convertJsonArrayLoop(code, Number(fix.args[1]));
  assert.equal(fixed, 'items = jsonget(body, "lines", "jsonarray");\r\nif (a == 1) {\r\n\tfor itemIndex in range(jsonarraysize(items)) {\r\n\t\titem = jsonarrayget(items, itemIndex, "json");\r\n\t\thold = jsonget(item, "hold", "boolean", false);\r\n\t}\r\n}\r\nreturn "";\r\n');
  assert.deepEqual(loops(fixed!), []);
});

test("the Quick Fix uses a free index name and reads a call only once", () => {
  const text = 'items = jsonarray();\nitemIndex = 1;\nfor item in items {\n\tx = item;\n}\n';
  assert.match(convertJsonArrayLoop(text, text.indexOf("for "))!, /for itemIndex2 in range\(jsonarraysize\(items\)\) \{\n\titem = jsonarrayget\(items, itemIndex2, "json"\);/);
  const call = 'for item in jsonget(body, "lines", "jsonarray") { n = jsonget(item, "n"); }\n';
  const fixed = convertJsonArrayLoop(call, 0)!;
  assert.match(fixed, /^itemList = jsonget\(body, "lines", "jsonarray"\);\nfor itemIndex in range\(jsonarraysize\(itemList\)\) \{\n\titem = jsonarrayget\(itemList, itemIndex, "json"\);/);
  assert.deepEqual(parse(fixed).diagnostics, []);
  assert.equal(convertJsonArrayLoop(text, 0), null);
});

const fixesFor = (body: string): string[] => quickFixesFor(loops(`items = jsonarray(text);\nfor item in items {\n\t${body}\n}\nreturn "";\n`)[0], PATH).map((f) => f.args[2]);

test("the Quick Fix reads each item as the type the loop needs, and offers a choice when the code does not show it", () => {
  assert.deepEqual(fixesFor('n = jsonget(item, "n");'), ["json"]);
  assert.deepEqual(fixesFor("n = jsonarraysize(item);"), ["jsonarray"]);
  assert.deepEqual(fixesFor("o = json(item);"), ["string"]);
  assert.deepEqual(fixesFor("o = jsonarray(item);"), ["string"]);
  assert.deepEqual(fixesFor('if (item == "A") { n = 1; }'), ["string"]);
  for (const body of ["jsonarrayappend(out, item);", 'o = item;\n\tn = jsonget(o, "a");', "total = total + item;"]) assert.deepEqual(fixesFor(body), ["json", "string"], body);
});

test("a loop the Quick Fix cannot rewrite safely is still an error, without a fix", () => {
  for (const code of [
    'items = jsonarray(text);\nfor item in items\n\tx = jsonget(item, "a");\nreturn "";\n',
    'if (a == 2)\n\tfor item in jsonarray("[1]") {\n\t\tx = item;\n\t}\nreturn "";\n',
    'items = jsonarray(text);\nfor item in items /* keep */ {\n\tx = item;\n}\nreturn "";\n',
    'items = jsonarray(text);\nfor item in items // keep\n{\n\tx = item;\n}\nreturn "";\n',
  ]) {
    const [found] = loops(code);
    assert.equal(found?.severity, "error", code);
    assert.deepEqual(quickFixesFor(found, PATH), [], code);
    assert.equal(convertJsonArrayLoop(code, code.indexOf("for ")), null, code);
  }
});

test("no bundled example is reported", () => {
  const { examples } = JSON.parse(read("resources/examples.json")) as { examples: { code: string }[] };
  for (const e of examples) assert.deepEqual(loops(e.code), [], e.code.slice(0, 200));
});

test("the AI is told, in the rules, the loops guide and the function pages", () => {
  const right = /range\(jsonarraysize\(/;
  const rule = read("resources/ai/bml.instructions.md").split("\n").find((l) => l.includes("Conditionals and loops")) ?? "";
  assert.match(rule, right);
  assert.match(rule, /jsonarrayget/);
  assert.match(rule, /json-array-loop/);
  const topics = readdirSync(new URL("../../resources/topics", import.meta.url)).map((name) => ({ name, content: read(`resources/topics/${name}`) }));
  assert.match(searchBmlTopics(topics, "for loop"), right);
  for (const name of ["jsonarray", "jsonarrayget", "jsonarraysize"]) assert.match(lookupBmlFunction(catalog, name), right, name);
});
