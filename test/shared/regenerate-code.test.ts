import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRegeneratePrompt, extractRegeneratedCode, regenerateConsentText } from "../../src/shared/regenerate-code.ts";

test("extractRegeneratedCode unwraps a fenced bml code block", () => {
  const response = "Here is the improved version:\n```bml\nx = 1;\nreturn x;\n```\nHope this helps.";
  assert.equal(extractRegeneratedCode(response), "x = 1;\nreturn x;");
});

test("extractRegeneratedCode falls back to raw trimmed text when there is no fence", () => {
  assert.equal(extractRegeneratedCode("  x = 1;\nreturn x;  "), "x = 1;\nreturn x;");
  assert.equal(extractRegeneratedCode("   \n  "), null);
});

test("buildRegeneratePrompt includes code, optional metadata, and retry errors", () => {
  const prompt = buildRegeneratePrompt({
    fileName: "calcTotal.bml",
    code: "x = 1;\nreturn x;",
    metaJson: '{"name":"Calc Total"}',
    previousErrors: ["Line 1: expected ';'"],
  });
  assert.match(prompt, /calcTotal\.bml/);
  assert.match(prompt, /x = 1;/);
  assert.match(prompt, /Calc Total/);
  assert.match(prompt, /expected ';'/);
});

test("regenerateConsentText names the file, line count, and character count", () => {
  const text = regenerateConsentText("calcTotal.bml", 12, 340);
  assert.match(text, /calcTotal\.bml/);
  assert.match(text, /12 lines/);
  assert.match(text, /340/);
});
