// Made-up code only: no customer names. Checks the rules behind resources/examples.json (REVIEW.md B4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BASE_PUBLIC_WORDS, anonymizeExamples } from "../../scripts/redaction/anonymize-examples.ts";
import type { Example } from "../../scripts/redaction/anonymize-examples.ts";

const keepNames = new Set(["bmql", "get", "jsonput", "sbappend", "stringbuilder", "sbtostring", "isnull"]);
const publicWords = new Set(BASE_PUBLIC_WORDS);
const example = (code: string, params: string[] = [], tags: string[] = []): Example => ({ kind: "util library", returnType: "String", params, tags, code });

test("names are replaced consistently; Oracle functions, keywords and system variables stay", () => {
  const { examples } = anonymizeExamples(
    [example('discountRate = get(widgetPrices, "rate");\nif (isnull(discountRate)) { return _system_user_login; }\nreturn discountRate;\n', ["widgetPrices"])],
    { keepNames, publicWords, bannedTerms: [] },
  );
  const code = examples[0].code;
  assert.doesNotMatch(code, /discountRate|widgetPrices/);
  assert.match(code, /\bget\(/);
  assert.match(code, /isnull\(/);
  assert.match(code, /_system_user_login/);
  const first = /^(\w+) = /.exec(code)?.[1];
  assert.ok(first !== undefined && code.includes(`return ${first};`), "the same name maps to the same placeholder");
  assert.equal(examples[0].params[0], /get\((\w+),/.exec(code)?.[1], "parameters use the same mapping as the code");
});

test("library calls and attribute suffixes keep their shape", () => {
  const { examples } = anonymizeExamples([example("x = util.getWidgetColor(gadgetCode_t, partSize_l);\nreturn x;\n")], { keepNames, publicWords, bannedTerms: [] });
  assert.match(examples[0].code, /util\.libFunction\d+\(attr\d+_t, attr\d+_l\)/);
});

test("bmql queries keep SQL words and link $variables to their code names", () => {
  const { examples } = anonymizeExamples(
    [example('likeText = "%";\nfound = bmql("select widgetColumn from GadgetTable where widgetColumn like $likeText");\nreturn "";\n')],
    { keepNames, publicWords, bannedTerms: [] },
  );
  const code = examples[0].code;
  const variable = /^(\w+) = "%";/.exec(code)?.[1];
  assert.match(code, /bmql\("select word\d+ from word\d+ where word\d+ like \$\w+"\)/);
  assert.ok(code.includes(`$${variable}"`), "the $variable in the query matches the renamed variable");
  assert.doesNotMatch(code, /widgetColumn|GadgetTable|likeText/);
});

test("comments are removed but line numbers stay", () => {
  const source = "// written for Widget Corp\nx = 1; /* gadget\nnotes */\nreturn x;\n";
  const { examples, stats } = anonymizeExamples([example(source)], { keepNames, publicWords, bannedTerms: [] });
  assert.doesNotMatch(examples[0].code, /Widget|gadget|notes/i);
  assert.equal(examples[0].code.split("\n").length, source.split("\n").length);
  assert.equal(stats.comments, 2);
});

test("banned terms from the scan report fail the leak check", () => {
  const { leaks } = anonymizeExamples([example('return "status";\n')], { keepNames, publicWords, bannedTerms: ["status"] });
  assert.deepEqual(leaks.map((l) => l.reason), ["banned"]);
});

test("a replaced name never survives in strings or comments", () => {
  const result = anonymizeExamples(
    [example("gadgetValue = 1;\nreturn gadgetValue;\n"), example('return "gadgetValue"; // gadgetValue\n')],
    { keepNames, publicWords, bannedTerms: [] },
  );
  assert.equal(result.leaks.length, 0);
  assert.doesNotMatch(result.examples.map((e) => e.code).join("\n"), /gadgetValue/);
});

test("tags with words outside the public vocabulary are dropped", () => {
  const { examples } = anonymizeExamples([example("return 1;\n", [], ["bmql", "widget corp pricing"])], { keepNames, publicWords, bannedTerms: [] });
  assert.deepEqual(examples[0].tags, ["bmql"]);
});

test("the shipped corpus was produced by the anonymiser", () => {
  const shipped = JSON.parse(readFileSync(new URL("../../resources/examples.json", import.meta.url), "utf8")) as { version: number; source: string };
  assert.equal(shipped.version, 2);
  assert.match(shipped.source, /scripts\/redaction\/build-examples\.ts/);
});
