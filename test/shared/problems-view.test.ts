import { test } from "node:test";
import assert from "node:assert/strict";
import { problemBadgeCount, problemsDescription, sortProblems, withProblemBadge } from "../../src/shared/problems-view.ts";
import type { ProblemItem, ProblemSeverity } from "../../src/shared/problems-view.ts";

const problem = (line: number, character: number, severity: ProblemSeverity, message = `${severity} at ${line}:${character}`): ProblemItem => ({
  line,
  character,
  endLine: line,
  endCharacter: character + 1,
  severity,
  message,
});

test("problems are listed in document order, by line then column", () => {
  const sorted = sortProblems([problem(4, 2, "error"), problem(1, 9, "warning"), problem(1, 3, "info"), problem(0, 0, "hint")]);
  assert.deepEqual(sorted.map((p) => [p.line, p.character]), [[0, 0], [1, 3], [1, 9], [4, 2]]);
});

test("sorting does not change the list it was given", () => {
  const input = [problem(2, 0, "error"), problem(1, 0, "error")];
  sortProblems(input);
  assert.deepEqual(input.map((p) => p.line), [2, 1]);
});

test("the description counts each severity that has problems", () => {
  assert.equal(problemsDescription([problem(0, 0, "error"), problem(1, 0, "error"), problem(2, 0, "warning")]), "2 errors, 1 warning");
  assert.equal(problemsDescription([problem(0, 0, "info")]), "1 info");
  assert.equal(problemsDescription([problem(0, 0, "hint"), problem(1, 0, "hint")]), "2 hints");
});

test("no problems reads as No problems", () => {
  assert.equal(problemsDescription([]), "No problems");
});

test("the explorer problem badge counts errors and warnings only, matching VS Code's number", () => {
  assert.equal(problemBadgeCount([problem(0, 0, "warning"), problem(1, 0, "warning"), problem(2, 0, "hint"), problem(3, 0, "info"), problem(4, 0, "error")]), 3);
  assert.equal(problemBadgeCount([problem(0, 0, "hint")]), 0);
});

test("withProblemBadge appends the count so every script row can keep it, not only the active file", () => {
  assert.equal(withProblemBadge("oraclecpqo", 7), "oraclecpqo · 7");
  assert.equal(withProblemBadge(undefined, 7), "7");
  assert.equal(withProblemBadge("oraclecpqo", 0), "oraclecpqo");
  assert.equal(withProblemBadge(undefined, 0), undefined);
});
