import { test } from "node:test";
import assert from "node:assert/strict";
import { languageStatusFor } from "../../src/shared/language-status.ts";

test("a script inside an environment names the customer and environment", () => {
  const status = languageStatusFor({ placement: "script", customer: "Acme", environment: "DEV", prod: false });
  assert.equal(status.text, "Acme / DEV");
  assert.equal(status.command, "argano.bml.manageEnvironments");
});

test("a prod script puts PROD in the language status text", () => {
  const status = languageStatusFor({ placement: "script", customer: "Acme", environment: "PROD", prod: true });
  assert.equal(status.text, "Acme / PROD (PROD)");
  assert.equal(status.command, "argano.bml.manageEnvironments");
});

test("a loose script asks to move into a CPQ library", () => {
  const status = languageStatusFor({ placement: "loose" });
  assert.equal(status.text, "Move to CPQ library");
  assert.equal(status.command, "argano.bml.moveToLibrary");
});
