// When a Save or Deploy may replace what CPQ has. Every doubt must end in "no" or in a longer look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCertainlySameUtil, mayReplace } from "../../src/shared/publish-check.ts";

const v = (bml: string, meta: string | null = '{"a":1}') => ({ bml, meta });

test("sending is allowed only when it replaces a version that the user knows", () => {
  const decide = (cpq: string | null, fetched: string | null, options: { sent?: string; isKnown?: boolean; wasOnCpq?: boolean } = {}): boolean =>
    mayReplace({ cpq: cpq === null ? null : v(cpq), upload: v("mine"), fetched: fetched === null ? null : v(fetched), sent: options.sent === undefined ? null : v(options.sent), isKnown: options.isKnown === true, wasOnCpq: options.wasOnCpq === true });
  assert.equal(decide("1", "1"), true, "CPQ did not change");
  assert.equal(decide("2", "1"), false, "somebody changed it");
  assert.equal(decide("mine", "1"), true, "CPQ already has this text");
  assert.equal(decide("sent", "1", { sent: "sent" }), true, "the user's own Save without an answer");
  assert.equal(decide("2", "1", { sent: "sent" }), false);
  assert.equal(decide(null, null), true, "a new script");
  assert.equal(decide(null, "1"), false, "somebody deleted it");
  assert.equal(decide(null, null, { wasOnCpq: true }), false, "deleted, and only the script status knows that CPQ had it");
  assert.equal(decide("1", null), false, "never fetched, but CPQ has one");
  assert.equal(decide("1", null, { isKnown: true }), true, "the script status knows it from the last download");
  assert.equal(decide("2", "1", { isKnown: true }), false, "a fetched version counts more than the script status");
});

test("a change of only the Meta file on CPQ counts, and blank space at the end does not", () => {
  const input = { upload: v("mine"), fetched: v("1"), sent: null, isKnown: false, wasOnCpq: false };
  assert.equal(mayReplace({ ...input, cpq: v("1", '{"a":2}') }), false);
  assert.equal(mayReplace({ ...input, cpq: v("1\r\n\n", '{ "a": 1 }') }), true);
});

const META = { name: "Tax", variableName: "tax", description: "d", returnType: "String", parameters: [{ name: "p", dataType: "Integer" }], libraryFunctions: [{ variableName: "x" }, { variableName: "y" }], attributes: [] };
const ANSWER = { ...META, scriptText: "return 1;\n", returnType: { lookupCode: 2, displayValue: "String" }, libraryFunctions: [{ variableName: "y" }, { variableName: "x" }], links: [] };
const FETCHED = v("return 1;", JSON.stringify(META));

test("one Util library is the same only when every compared field agrees", () => {
  assert.equal(isCertainlySameUtil(ANSWER, FETCHED), true);
  const changes = { scriptText: "return 2;", name: "Other", description: "other", returnType: "Integer", parameters: [], libraryFunctions: [], attributes: [{ variableName: "a" }] };
  assert.equal(isCertainlySameUtil(ANSWER, v("return 1;", JSON.stringify({ ...META, unknown: 1 }))), false, "a field that is not compared");
  for (const [field, value] of Object.entries(changes)) assert.equal(isCertainlySameUtil({ ...ANSWER, [field]: value }, FETCHED), false, field);
});

test("an answer or a Meta file that cannot be read is never the same", () => {
  for (const answer of [null, undefined, "x", [], {}, { ...ANSWER, scriptText: undefined }]) assert.equal(isCertainlySameUtil(answer, FETCHED), false);
  for (const meta of [null, "{", "[]", "null"]) assert.equal(isCertainlySameUtil(ANSWER, v("return 1;", meta)), false);
});
