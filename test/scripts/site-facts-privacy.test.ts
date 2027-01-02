import { test } from "node:test";
import assert from "node:assert/strict";
import { codeLines, PersonalValues, problemText, shapeLines } from "../../scripts/site-facts/privacy.ts";

const jones = { login: "jjones", firstName: "John", lastName: "Jones", email: "john.jones@example.com", status: { value: 1, displayValue: "Active" }, groups: { items: [{ label: "Sales East", variableName: "salesEast" }] } };

const knowing = (...values: unknown[]): PersonalValues => {
  const personal = new PersonalValues();
  values.forEach((value) => personal.learn(value));
  return personal;
};

test("a shape has field names, JSON types and counts, and no value", () => {
  const lines = shapeLines([jones, { ...jones, email: null }], knowing(jones));
  assert.deepEqual(lines, [
    "email: null | string (2)",
    "firstName: string (2)",
    "groups: object (2)",
    "groups.items: array (2)",
    "groups.items[]: object (2)",
    "groups.items[].label: string (2)",
    "groups.items[].variableName: string (2)",
    "lastName: string (2)",
    "login: string (2)",
    "status: object (2)",
    "status.displayValue: string (2)",
    "status.value: number (2)",
  ]);
});

test("a field name that is a known value or no plain name is not shown", () => {
  const text = shapeLines([{ jjones: 1, "Jane Doe": 2, "x@example.com": 3, login: "a" }], knowing(jones)).join("\n");
  assert.equal(text, "(other field): number (3)\nlogin: string (1)");
});

test("segments inside segments are one line for each field", () => {
  const leaf = { variableName: "a", checked: true };
  const lines = shapeLines([{ ...leaf, segments: { items: [{ ...leaf, segments: { items: [leaf] } }] } }], new PersonalValues());
  assert.deepEqual(lines.filter((line) => line.includes("checked")), ["checked: boolean (1)", "segments.items[].checked: boolean (2)"]);
});

test("codes are shown with their words, their JSON type and how often they occur", () => {
  const inactive = { ...jones, status: { value: 0, displayValue: "Inactive" } };
  assert.deepEqual(codeLines([jones, jones, inactive, {}], "status"), ["number 1 = Active (2)", "number 0 = Inactive (1)", "not sent (1)"]);
});

test("a message of CPQ keeps its words and field names but no known value, address or quoted text", () => {
  const personal = knowing(jones, "secret-Pass9");
  const clean = (detail: string): string | null => problemText({ title: "Bad Request", detail }, personal);
  assert.equal(clean("User JJones of Sales East has no field 'status'."), "Bad Request: User [removed] of [removed] has no field 'status'.");
  assert.equal(clean("Jones cannot use secret-Pass9"), "Bad Request: [removed] cannot use [removed]");
  assert.equal(clean('Ask "Mary Major" or mary@other.example, see https://acme.example.com/a?b=c on acme.bigmachines.com, 5551234567'), "Bad Request: Ask [removed] or [removed], see [removed] on [removed], [removed]");
  assert.equal(clean("The user's password isn't long enough"), "Bad Request: The user's password isn't long enough");
});

test("details in a list are read, and an answer without a known message gives none", () => {
  const personal = knowing(jones);
  assert.equal(problemText({ title: "No", "o:errorDetails": [{ detail: "jjones is locked" }] }, personal), "No: [removed] is locked");
  assert.equal(problemText({ login: "jjones" }, personal), null);
  assert.equal(problemText("<html>jjones</html>", personal), null);
});
