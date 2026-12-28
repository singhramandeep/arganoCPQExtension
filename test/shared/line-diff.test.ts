import { test } from "node:test";
import assert from "node:assert/strict";
import { diffCounts, diffHunks, diffLines } from "../../src/shared/line-diff.ts";

const marks = (a: string, b: string): string => diffLines(a, b).map((l) => ({ same: " ", added: "+", removed: "-" })[l.kind] + l.text).join("\n");

test("a changed line is a removed one and an added one, with the line numbers of both sides", () => {
  assert.equal(marks("a\nb\nc", "a\nB\nc"), " a\n-b\n+B\n c");
  assert.deepEqual(diffLines("a\nb", "a\nx\nb").map(({ oldLine, newLine }) => [oldLine, newLine]), [[1, 1], [null, 2], [2, 3]]);
});

test("line ends and a newline at the end are no difference", () => {
  assert.deepEqual(diffCounts(diffLines("a\r\nb\r\n", "a\nb")), { added: 0, removed: 0 });
});

test("empty texts", () => {
  assert.deepEqual(diffLines("", ""), []);
  assert.equal(marks("", "a\nb"), "+a\n+b");
  assert.equal(marks("a", ""), "-a");
});

test("both texts can be made from the lines, for many random changes", () => {
  let seed = 7;
  const random = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const text = (): string[] => Array.from({ length: random(14) }, () => "abcd"[random(4)]);
    const [a, b] = [text(), text()];
    const lines = diffLines(a.join("\n"), b.join("\n"));
    assert.deepEqual(lines.filter((l) => l.kind !== "added").map((l) => l.text), a);
    assert.deepEqual(lines.filter((l) => l.kind !== "removed").map((l) => l.text), b);
  }
});

test("texts with nothing in common are shown as replaced, without a long search", () => {
  const long = (word: string): string => Array.from({ length: 4000 }, (_, i) => `${word}${i}`).join("\n");
  const started = Date.now();
  assert.deepEqual(diffCounts(diffLines(long("a"), long("b"))), { added: 4000, removed: 4000 });
  assert.ok(Date.now() - started < 3000);
});

test("only the changes with the lines around them are shown", () => {
  const numbers = Array.from({ length: 40 }, (_, i) => String(i + 1));
  const changed = numbers.map((n) => (n === "10" || n === "14" || n === "30" ? `${n}!` : n));
  const hunks = diffHunks(diffLines(numbers.join("\n"), changed.join("\n")), 2);
  assert.deepEqual(hunks.map((h) => [h[0].text, h.at(-1)?.text, h.length]), [["8", "16", 11], ["28", "32", 6]]);
  assert.deepEqual(diffHunks(diffLines("a", "a")), []);
});
