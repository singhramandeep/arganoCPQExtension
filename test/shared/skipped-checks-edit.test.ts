// The actions of the Skipped Checks page: one comment out, the rest of the script stays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { removeIgnoredRule, removeVerifyComment } from "../../src/shared/skipped-checks-edit.ts";
import type { TextEdit } from "../../src/shared/features/navigation.ts";

const apply = (source: string, edit: TextEdit | null): string | null => (edit === null ? null : source.slice(0, edit.start) + edit.newText + source.slice(edit.end));

test("the comment goes when it names only that rule, and other rules stay in it", () => {
  const one = 'a = 1;\r\nprint a; //bml-ignore print-statement\r\nreturn "";\r\n';
  assert.equal(apply(one, removeIgnoredRule(one, 2, "print-statement")), 'a = 1;\r\nprint a;\r\nreturn "";\r\n');
  const three = "print a; //bml-ignore print-statement, unused-variable old-rule\n";
  assert.equal(apply(three, removeIgnoredRule(three, 1, "unused-variable")), "print a; //bml-ignore print-statement, old-rule\n");
  assert.equal(apply(three, removeIgnoredRule(three, 1, "old-rule")), "print a; //bml-ignore print-statement, unused-variable\n");
  const reason = "print a; // bml-ignore print-statement - agreed with Jo\n";
  assert.equal(apply(reason, removeIgnoredRule(reason, 1, "print-statement")), "print a; // bml-ignore - agreed with Jo\n");
});

test("a line without the rule, or with the text in a string, is not changed", () => {
  const source = 'x = "//bml-ignore print-statement";\nprint x; //bml-ignore unused-variable\ny = "//VERIFY_VARIABLE";\n';
  assert.equal(removeIgnoredRule(source, 1, "print-statement"), null);
  assert.equal(removeIgnoredRule(source, 2, "print-statement"), null);
  assert.equal(removeIgnoredRule(source, 9, "print-statement"), null);
  assert.equal(removeVerifyComment(source, 3), null);
});

test("the verify comment goes with the spaces before it", () => {
  const source = "x = y;  //VERIFY_VARIABLE is it y?\nz = x; //VERIFY_VARIABLE\n";
  assert.equal(apply(source, removeVerifyComment(source, 1)), "x = y;\nz = x; //VERIFY_VARIABLE\n");
});
