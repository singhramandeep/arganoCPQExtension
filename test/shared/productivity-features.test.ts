import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../../src/shared/parser.ts";
import { calculateComplexity, MAX_CYCLOMATIC_COMPLEXITY } from "../../src/shared/complexity.ts";
import { commentAllPrintStatements, convertAssignToStringBuilder, findLoopStringConcats } from "../../src/shared/code-transforms.ts";
import { auditScriptForPublish, prePublishSummary } from "../../src/shared/pre-publish.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";

test("calculateComplexity computes cyclomatic complexity, nesting depth, and bmql-in-loop", () => {
  const simple = "x = 1;\nreturn x;";
  const simpleMetrics = calculateComplexity(parse(simple).program, simple);
  assert.equal(simpleMetrics.cyclomaticComplexity, 1);
  assert.equal(simpleMetrics.maxNestingDepth, 0);
  assert.equal(simpleMetrics.lineCount, 2);
  assert.equal(simpleMetrics.bmqlInLoopOffsets.length, 0);

  const complex = [
    "for item in items {",
    "  if (a and b or c) {",
    "    rows = bmql(\"select id from tbl\");",
    "  } elif (d) {",
    "    x = 2;",
    "  }",
    "}",
  ].join("\n");
  const metrics = calculateComplexity(parse(complex).program, complex);
  // 1 base + 1 for + 2 if/elif + 1 and + 1 or = 6
  assert.equal(metrics.cyclomaticComplexity, 6);
  assert.equal(metrics.maxNestingDepth, 2);
  assert.equal(metrics.bmqlInLoopOffsets.length, 1);
});

test("findLoopStringConcats ignores numeric counters and numeric additions inside loops", () => {
  const source = [
    "selectedLineCount = 0;",
    "total = 0.0;",
    "for line in transactionLine {",
    "  selectedLineCount = selectedLineCount + 1;",
    "  total = total + line.netPrice_l;",
    "}",
  ].join("\n");
  const { program } = parse(source);
  assert.equal(findLoopStringConcats(program).length, 0);
});

test("findLoopStringConcats detects x = x + ... inside loops and convertAssignToStringBuilder refactors it", () => {
  const source = [
    'out = "";',
    "for item in items {",
    '  out = out + item + ",";',
    "}",
    "return out;",
  ].join("\n");
  const program = parse(source).program;
  const concats = findLoopStringConcats(program);
  assert.equal(concats.length, 1);
  assert.equal(concats[0].target, "out");

  const refactored = convertAssignToStringBuilder(source, concats[0].start, concats[0].end);
  assert.ok(refactored !== null);
  assert.match(refactored, /out_sb\s*=\s*stringbuilder\(\);/);
  assert.match(refactored, /sbappend\(out_sb,/);
  assert.match(refactored, /out\s*=\s*sbtostring\(out_sb\);/);
});

test("commentAllPrintStatements comments out every print statement and returns count", () => {
  const source = [
    "x = 1;",
    'print "debug " + x;',
    "if (x > 0) {",
    "  print(x);",
    "}",
    "return x;",
  ].join("\n");
  const res = commentAllPrintStatements(source);
  assert.equal(res.count, 2);
  assert.match(res.text, /\/\/ print "debug " \+ x;/);
  assert.match(res.text, /\/\/ print\(x\);/);
  assert.equal(parse(res.text).diagnostics.length, 0);
});

test("auditScriptForPublish flags dirty status, prints, VERIFY_VARIABLE, high complexity, and bmql in loop", () => {
  const issues = auditScriptForPublish({
    filePath: "/ws/Acme/DEV/developerTools/bmlLibrary/fn/fn.bml",
    source: "x = foo_t; //VERIFY_VARIABLE\nprint x;",
    validationStatus: "dirty",
    diagnostics: [
      { code: "print-statement", severity: "hint", message: "print", start: 0, end: 5 },
      { code: "undeclared-library", severity: "warning", message: "undeclared", start: 0, end: 5 },
    ],
    metrics: {
      cyclomaticComplexity: MAX_CYCLOMATIC_COMPLEXITY + 3,
      maxNestingDepth: 2,
      lineCount: 20,
      bmqlInLoopOffsets: [{ start: 0, end: 10 }],
    },
  });
  const rules = new Set(issues.map((i) => i.rule));
  assert.ok(rules.has("validation-status"));
  assert.ok(rules.has("verify-variable"));
  assert.ok(rules.has("print-statement"));
  assert.ok(rules.has("undeclared-library"));
  assert.ok(rules.has("high-complexity"));
  assert.ok(rules.has("bmql-in-loop"));
});

test("auditScriptForPublish respects //bml-ignore lines and rules turned off in .bmlrules.json", () => {
  const source = 'print "a"; //bml-ignore print-statement\nfor x in y {\n\tr = bmql("select a from t"); //bml-ignore bmql-in-loop\n}\n';
  const printStart = source.indexOf("print");
  const bmqlStart = source.indexOf("bmql");
  const issues = auditScriptForPublish({
    filePath: "/ws/a/dev/developerTools/bmlLibrary/fn/fn.bml",
    source,
    validationStatus: "clean",
    diagnostics: [{ code: "print-statement", severity: "hint", message: "print", start: printStart, end: printStart + 5 }],
    metrics: { cyclomaticComplexity: MAX_CYCLOMATIC_COMPLEXITY + 3, maxNestingDepth: 1, lineCount: 4, bmqlInLoopOffsets: [{ start: bmqlStart, end: bmqlStart + 4 }] },
    suppress: { comments: parse(source).comments, rules: { "high-complexity": "off" } },
  });
  assert.deepEqual(issues, []);
});

test("the pre-publish summary counts left-out files, and does not pass when all are left out", () => {
  const issue = { filePath: "/ws/a.bml", severity: "warning" as const, rule: "print-statement", message: "m" };
  assert.deepEqual(prePublishSummary(2, 0, []), { passed: true, message: "Pre-Publish Check passed for 2 file(s). Ready to publish." });
  assert.deepEqual(prePublishSummary(2, 1, []), { passed: true, message: "Pre-Publish Check passed for 2 file(s). Ready to publish. 1 left-out file was skipped." });
  assert.deepEqual(prePublishSummary(1, 3, [issue]), {
    passed: false,
    message: "Pre-Publish Check found 0 error(s) and 1 warning(s) across 1 file(s). 3 left-out files were skipped.",
  });
  assert.deepEqual(prePublishSummary(0, 2, []), { passed: false, message: "Pre-Publish Check did not check anything: every file to check is left out of the checks (2 left-out files)." });
});

test("quickFixesFor offers fixes for print-statement and string-concat-in-loop", () => {
  const printFixes = quickFixesFor(
    { code: "print-statement", severity: "hint", message: "print", start: 10, end: 20, data: { start: "10", end: "20" } },
    "/a.bml",
  );
  assert.equal(printFixes.length, 1);
  assert.match(printFixes[0].title, /Comment out print/i);

  const sbFixes = quickFixesFor(
    { code: "string-concat-in-loop", severity: "warning", message: "concat", start: 15, end: 35, data: { start: "15", end: "35", target: "out" } },
    "/a.bml",
  );
  assert.equal(sbFixes.length, 1);
  assert.match(sbFixes[0].title, /stringbuilder/i);
});
