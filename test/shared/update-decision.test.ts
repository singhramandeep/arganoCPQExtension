// What a download does with one script: only "update" writes over the user's file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameMeta, updateDecision, withMetaOf } from "../../src/shared/update-decision.ts";

const v = (bml: string, meta: string | null = '{"a":1}') => ({ bml, meta });

test("the decision for every combination of the three versions", () => {
  const decide = (fetched: string | null, local: string, cpq: string, isKnownUnchanged = false): string =>
    updateDecision({ fetched: fetched === null ? null : v(fetched), local: v(local), cpq: v(cpq), isKnownUnchanged });
  assert.equal(decide("1", "1", "1"), "same");
  assert.equal(decide("1", "1", "2"), "update", "only CPQ changed");
  assert.equal(decide("1", "mine", "1"), "keep", "only the user changed");
  assert.equal(decide("1", "mine", "2"), "conflict", "both changed");
  assert.equal(decide("1", "2", "2"), "same", "both made the same change");
  assert.equal(decide(null, "1", "1"), "same");
  assert.equal(decide(null, "1", "2", true), "update", "no fetched version, but known to be CPQ's");
  assert.equal(decide(null, "1", "2", false), "conflict", "no fetched version: nobody knows whose change it is");
  assert.equal(decide("1", "mine", "2", true), "conflict", "the fetched version counts more than the fingerprint");
});

test("a change of only the Meta file counts too", () => {
  const decide = (local: string, cpq: string): string => updateDecision({ fetched: v("1", '{"d":"x"}'), local: v("1", local), cpq: v("1", cpq), isKnownUnchanged: false });
  assert.equal(decide('{"d":"mine"}', '{"d":"x"}'), "keep");
  assert.equal(decide('{"d":"x"}', '{"d":"new"}'), "update");
  assert.equal(decide('{"d":"mine"}', '{"d":"new"}'), "conflict");
});

test("Meta files are the same when only key order or spaces differ", () => {
  assert.ok(sameMeta('{"a":1,"b":{"c":2,"d":3}}', '{ "b": { "d": 3, "c": 2 },\r\n "a": 1 }'));
  assert.equal(sameMeta('{"p":[1,2]}', '{"p":[2,1]}'), false, "the order of parameters matters");
  assert.equal(sameMeta('{"a":1}', null), false);
  assert.equal(sameMeta("{ broken", '{"a":1}'), false);
  assert.deepEqual(withMetaOf(v("2", null), v("1", '{"mine":1}')), v("2", '{"mine":1}'));
});
