// The environment item in the bottom bar: what it says, when it is red and when it is hidden.

import { test } from "node:test";
import assert from "node:assert/strict";
import { environmentBarItem } from "../../src/shared/environment-bar.ts";

const dev = { customer: "Acme", environment: "DEV", type: "non-prod" as const, url: "https://dev.example.com" };

test("an open script shows its customer and environment", () => {
  const item = environmentBarItem({ open: dev, hasBml: true, hasCustomers: true });
  assert.equal(item?.text, "$(server-environment) Acme / DEV");
  assert.equal(item?.prod, false);
  assert.match(item?.tooltip ?? "", /^https:\/\/dev\.example\.com\n/);
});

test("production is marked in words and is red", () => {
  const item = environmentBarItem({ open: { ...dev, environment: "LIVE", type: "prod" }, hasBml: true, hasCustomers: true });
  assert.equal(item?.text, "$(server-environment) Acme / LIVE (PROD)");
  assert.equal(item?.prod, true);
});

test("without an open script it says CPQ Workbench, and is hidden only without BML and without customers", () => {
  for (const [hasBml, hasCustomers] of [[true, true], [true, false], [false, true]]) {
    assert.equal(environmentBarItem({ open: null, hasBml, hasCustomers })?.text, "$(server-environment) CPQ Workbench");
  }
  assert.equal(environmentBarItem({ open: null, hasBml: false, hasCustomers: false }), null);
});

test("the title of the environment is shown, and production is not said twice", () => {
  const text = (place: object): string | undefined => environmentBarItem({ open: { ...dev, ...place }, hasBml: true, hasCustomers: true })?.text;
  assert.equal(text({ environment: "DEV-FIX", title: "DEV-FIX (DEV)" }), "$(server-environment) Acme / DEV-FIX (DEV)");
  assert.equal(text({ environment: "LIVE", title: "LIVE (PROD)", type: "prod" }), "$(server-environment) Acme / LIVE (PROD)");
});

test("a read-only environment says so in words, and production stays red", () => {
  const shown = (over: object): string | undefined => environmentBarItem({ open: { ...dev, mode: "read-only", ...over }, hasBml: true, hasCustomers: true })?.text;
  assert.equal(shown({}), "$(server-environment) Acme / DEV, Read-only");
  assert.equal(shown({ environment: "PROD", type: "prod" }), "$(server-environment) Acme / PROD (PROD), Read-only");
  assert.equal(shown({ mode: "read-write" }), "$(server-environment) Acme / DEV");
});
