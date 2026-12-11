import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readJson = (relative: string): any => JSON.parse(readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8"));

test("script meta schema requires the CPQ fields and allows extra properties", () => {
  const schema = readJson("resources/schemas/script-meta.schema.json");
  assert.deepEqual([...schema.required].sort(), ["libraryFunctions", "parameters", "returnType", "variableName"]);
  assert.equal(schema.additionalProperties, true);
  for (const key of ["attributes", "mainDocAttributes", "subDocAttributes", "systemAttributes"]) {
    assert.equal(schema.properties[key].type, "array");
  }
});

test("environment marker schema requires customer and environment", () => {
  const schema = readJson("resources/schemas/bmlenv.schema.json");
  assert.deepEqual([...schema.required].sort(), ["customer", "environment"]);
  assert.equal(schema.additionalProperties, true);
  assert.equal(schema.properties.customer.type, "string");
  assert.equal(schema.properties.environment.type, "string");
});

test("the library tree is an activity bar view with a welcome action", () => {
  const { contributes } = readJson("package.json");
  assert.equal(contributes.views.explorer, undefined);
  assert.equal(contributes.viewsContainers.activitybar[0].id, "argano-cpq");
  assert.equal(contributes.views["argano-cpq"][0].id, "argano.bml.explorer");
  assert.equal(contributes.viewsWelcome[0].view, "argano.bml.explorer");
  assert.match(contributes.viewsWelcome[0].contents, /command:argano\.bml\.manageEnvironments/);
  const validation = contributes.jsonValidation;
  assert.ok(validation.some((entry: { fileMatch: string }) => entry.fileMatch === "*-meta.json"));
  assert.ok(validation.some((entry: { fileMatch: string }) => entry.fileMatch === ".bmlenv.json"));
});
