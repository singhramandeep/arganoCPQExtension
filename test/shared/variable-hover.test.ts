// What the hover says about a local variable, a loop variable and a parameter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOVER_COMMANDS } from "../../src/shared/features/hover-commands.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { at, metaJson, utilPath } from "../helpers/script.ts";

const PATH = utilPath("helper");

/** The hover at the `|` in `code`. `parameters` are those of the Meta file; null means that there is none. */
function hover(code: string, parameters: { name: string; type: string }[] | null = []): string {
  const { ctx, offset } = at({ path: PATH, code, ...(parameters === null ? {} : { meta: metaJson("helper", { parameters }) }) });
  return hoverAt(ctx, offset)?.markdown ?? "";
}

const title = (markdown: string): string => markdown.split("\n")[1];
const firstValue = (markdown: string): string | undefined => /\*\*First value\*\*: (.*) on \[line/.exec(markdown)?.[1];

function lineLink(markdown: string): { text: string; command: string; args: unknown[] } {
  const [, text, command, args] = /\[([^\]]+)\]\(command:([\w.]+)\?([^)]*)\)/.exec(markdown) ?? [];
  assert.ok(args !== undefined, `expected a link in ${markdown}`);
  return { text, command, args: JSON.parse(decodeURIComponent(args)) as unknown[] };
}

test("a local variable shows its type when the code makes it certain", () => {
  assert.equal(title(hover('name = "a";\nreturn na|me;\n')), "(local variable) name: String");
  assert.equal(title(hover("total = 1;\ntotal = total + 1.5;\nreturn to|tal;\n")), "(local variable) total: Float");
  assert.equal(title(hover("copy = price;\nreturn co|py;\n", [{ name: "price", type: "Float" }])), "(local variable) copy: Float");
});

test("a local variable shows no type when it is not certain", () => {
  assert.equal(title(hover('x = 1;\nx = "a";\nreturn |x;\n')), "(local variable) x");
  assert.equal(title(hover("x = util.other();\nreturn |x;\n")), "(local variable) x");
  assert.equal(title(hover("x = 1;\ny = = ;\nreturn |x;\n")), "(local variable) x", "a syntax error can hide an assignment");
});

test("the first value is the text of the first assignment in the script, wherever the hover is", () => {
  for (const code of ["to|tal = 1;\ntotal = 2;\n", "total = 1;\nto|tal = 2;\n", "x = to|tal;\nif (x == 1) {\n  total = 1;\n}\ntotal = 2;\n"]) assert.equal(firstValue(hover(code)), "`1`");
});

test("the first value keeps its brackets and is shown on one line, without comments", () => {
  assert.equal(firstValue(hover("x = 1;\ntot|al = (x + 1) * (x + 2);\n")), "`(x + 1) * (x + 2)`");
  for (const eol of ["\n", "\r\n"]) assert.equal(firstValue(hover(["tot|al = 1 // one; two", "  /* and */ + 2;", ""].join(eol))), "`1 + 2`");
});

test("a first value of 80 characters is whole, and a longer one is shortened to 80", () => {
  const whole = `"${"a".repeat(78)}"`;
  assert.equal(firstValue(hover(`na|me = ${whole};\n`)), `\`${whole}\``);
  assert.equal(firstValue(hover(`na|me = "${"a".repeat(79)}";\n`)), `\`"${"a".repeat(78)}…\``);
});

test("a first value that looks like Markdown is plain code", () => {
  assert.equal(firstValue(hover('na|me = "[x](command:evil) **b** `c`";\n')), '``"[x](command:evil) **b** `c`"``');
});

test("the line number links to the line of the first value, and VS Code trusts the link", () => {
  const link = lineLink(hover("// note\n\ntotal = 1;\nreturn to|tal;\n"));
  assert.deepEqual(link, { text: "line 3", command: "argano.bml.openScriptLine", args: [{ path: PATH, line: 3 }] });
  assert.ok(HOVER_COMMANDS.includes(link.command));
});

test("the number of assignments is shown when there is more than one", () => {
  assert.match(hover("x = 1;\nif (x == 1) {\n  x = 2;\n}\nx = 3;\nreturn |x;\n"), /\*\*Assigned\*\*: 3 times/);
  assert.doesNotMatch(hover("x = 1;\nreturn |x;\n"), /Assigned/);
  assert.doesNotMatch(hover('a = string[2];\na[0] = "x";\na[1] = "y";\nreturn |a;\n'), /Assigned/, "an element is not the variable");
});

test("an assignment without a value yet shows no first value", () => {
  const md = hover("to|tal = ;\n");
  assert.match(md, /\(local variable\) total/);
  assert.doesNotMatch(md, /First value/);
});

test("a loop variable is described as one and has no first value", () => {
  const md = hover('x = 1;\nfor part in split("a,b", ",") {\n  print pa|rt;\n}\n');
  assert.equal(title(md), "(local variable) part");
  assert.match(md, /\*\*Loop variable\*\*: gets each item of `split\("a,b", ","\)` in the loop on \[line 2\]/);
  assert.equal(lineLink(md).text, "line 2");
  assert.doesNotMatch(md, /First value/);
  assert.doesNotMatch(hover("i = 0;\nfor i in list {\n  print |i;\n}\n"), /First value/, "also when it had a value before the loop");
});

test("a loop variable of several loops names the loop with the hover", () => {
  const code = (first: string, second: string) => `for i in one {\n  print ${first};\n}\nfor i in two {\n  print ${second};\n}\n`;
  assert.match(hover(code("|i", "i")), /`one` in the loop on \[line 1\]/);
  assert.match(hover(code("i", "|i")), /`two` in the loop on \[line 4\]/);
});

test("a parameter shows its type and that the Meta file declares it, also when the script assigns it again", () => {
  for (const code of ["return pri|ce;\n", "price = 2;\nreturn pri|ce;\n"]) {
    const md = hover(code, [{ name: "price", type: "Float" }]);
    assert.equal(title(md), "(parameter) price: Float");
    assert.match(md, /Declared in `-meta\.json`/);
    assert.doesNotMatch(md, /local variable/);
  }
});

test("a parameter known only from the generated header is not said to be in the Meta file", () => {
  const md = hover("// NAME: Helper\n// VARNAME: helper\n// PARAM: price (Float)\nreturn pri|ce;\n", null);
  assert.equal(title(md), "(parameter) price: Float");
  assert.doesNotMatch(md, /meta\.json/);
});
