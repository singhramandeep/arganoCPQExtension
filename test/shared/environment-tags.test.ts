// The environment tag: the list, what is recognised from a name, what is shown, and one use for each customer.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ENVIRONMENT_TAGS, environmentTitle, tagOf, tagProblem, typeOfTag, usedTags } from "../../src/shared/environment-tags.ts";
import { parseCustomers } from "../../src/shared/environments.ts";
import type { Environment } from "../../src/shared/environments.ts";

const env = (name: string, tag?: string): Environment => ({ name, type: "non-prod", url: "https://dev.example.com", username: "u", ...(tag === undefined ? {} : { tag }) });

test("the list has 33 tags, and only PROD and the PRODFIX ones are production", () => {
  assert.equal(ENVIRONMENT_TAGS.length, 33);
  assert.equal(new Set(ENVIRONMENT_TAGS).size, 33);
  for (const tag of ["DEV", "DEV3", "SIT1", "TEST3", "UAT", "QA2", "STAGE", "TRAIN3", "PRODFIX3", "PROD"]) assert.ok(ENVIRONMENT_TAGS.includes(tag), tag);
  for (const tag of ["TEST4", "PROD1"]) assert.ok(!ENVIRONMENT_TAGS.includes(tag), tag);
  assert.deepEqual(ENVIRONMENT_TAGS.filter((tag) => typeOfTag(tag) === "prod"), ["PRODFIX", "PRODFIX1", "PRODFIX2", "PRODFIX3", "PROD"]);
});

test("a name on the list is recognised in any capitals, and a chosen tag wins", () => {
  assert.equal(tagOf(env("Dev")), "DEV");
  assert.equal(tagOf(env("DEV-FIX")), undefined);
  assert.equal(tagOf(env("DEV-FIX", "DEV")), "DEV");
  assert.equal(tagOf(env("TEST", "SIT")), "SIT");
  assert.equal(tagOf(env("DEV-FIX", "nonsense")), undefined);
});

test("the title shows the tag behind a name that says something else", () => {
  assert.equal(environmentTitle(env("DEV-FIX", "DEV")), "DEV-FIX (DEV)");
  assert.equal(environmentTitle(env("Dev")), "DEV");
  assert.equal(environmentTitle(env("dev", "DEV")), "DEV");
  assert.equal(environmentTitle(env("Sandbox")), "Sandbox");
});

test("a customer has each tag once, also when it comes from the name", () => {
  const customer = { name: "Acme", environments: [env("Dev"), env("DEV-NEW", "TEST")] };
  assert.deepEqual([...usedTags(customer.environments, null)], [["DEV", "DEV"], ["TEST", "DEV-NEW (TEST)"]]);
  assert.equal(tagProblem(customer, null, "DEV"), "Acme already has a DEV environment: DEV. Choose another one.");
  assert.equal(tagProblem(customer, "dev", "DEV"), null);
  assert.equal(tagProblem(customer, "DEV-NEW", "SIT"), null);
  assert.match(tagProblem(customer, null, "") ?? "", /^Choose which environment/);
});

test("the settings keep a tag from the list, and one that is not in it does not lose the environment", () => {
  const read = parseCustomers([{ name: "Acme", environments: [env("DEV-FIX", "DEV"), env("Other", "WRONG")] }]).customers[0].environments;
  assert.deepEqual(read.map((e) => [e.name, e.tag]), [["DEV-FIX", "DEV"], ["Other", undefined]]);
});
