import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllCodePath, locationParts, planAllCode } from "../../src/shared/all-code.ts";

const paths = (items: unknown[]): string[] => planAllCode(items).files.map((f) => f.segments.join("/"));
const script = (path: unknown, scriptText: unknown = "return 1;"): unknown => ({ path, scriptText });

test("a location becomes folders and a name", () => {
  assert.deepEqual(locationParts("Configuration Recommended Item : allEquipment:vision:servers : Recommended Items Rule (SLA Parts)"), [
    "Configuration Recommended Item", "allEquipment", "vision", "servers", "Recommended Items Rule (SLA Parts)",
  ]);
  assert.deepEqual(locationParts("Kind : a:b : Discount: EMEA"), ["Kind", "a", "b", "Discount: EMEA"], "the name keeps its colon");
  assert.deepEqual(locationParts("Kind : name"), ["Kind", "name"]);
  assert.deepEqual(locationParts("Kind:a:name"), ["Kind", "a", "name"]);
  assert.deepEqual(locationParts(" : "), ["No location"]);
});

test("names are safe on disk and never lead out of the folder", () => {
  assert.deepEqual(paths([script("Kind : ..:con:a/b : What? <1>")]), ["Kind/-/_con/a-b/What- -1-.bml"]);
  const [long] = paths([script(`Kind : a : ${"x".repeat(300)}`)]);
  assert.ok(long.length < 100);
  assert.deepEqual(paths([script(undefined)]), ["No location.bml"]);
});

test("the same location again is marked as duplicate, and another location with the same name on disk gets a number", () => {
  const plan = planAllCode([script("K : a : R", "1"), script("K : a : R", "2"), script("K : a : R", "3"), script("K : a : r", "4"), script("K : a : R?", "5"), script("K : a : R*", "6")]);
  assert.deepEqual(plan.files.map((f) => `${f.segments.join("/")}=${f.text}`), [
    "K/a/R.bml=1", "K/a/R (duplicate).bml=2", "K/a/R (duplicate 2).bml=3", "K/a/r (2).bml=4", "K/a/R-.bml=5", "K/a/R- (2).bml=6",
  ]);
  assert.equal(plan.duplicates, 2);
});

test("the locations are kept once each, exactly as CPQ sent them", () => {
  const plan = planAllCode([script("K : b : R "), script("K : a:c : R"), script("K : b : R "), script("K : x : R", null), null]);
  assert.deepEqual(plan.locations, ["K : a:c : R", "K : b : R ", "K : x : R"], "also a result without code");
  assert.equal(plan.withoutCode, 2);
});

test("isAllCodePath knows the folder on every system", () => {
  assert.ok(isAllCodePath("C:\\ws\\acme\\dev\\all-code\\Kind\\a.bml"));
  assert.ok(isAllCodePath("/ws/acme/dev/all-code/a.bml"));
  assert.ok(!isAllCodePath("/ws/acme/dev/developerTools/bmlLibrary/all-code.bml"));
});
