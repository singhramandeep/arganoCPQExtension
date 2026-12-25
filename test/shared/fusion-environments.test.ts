import { test } from "node:test";
import assert from "node:assert/strict";
import { cpqRestBase, environmentPlatform, parseCustomers, validateEnvironment } from "../../src/shared/environments.ts";

test("environmentPlatform defaults to standalone when omitted", () => {
  assert.equal(environmentPlatform({}), "standalone");
  assert.equal(environmentPlatform({ platform: "standalone" }), "standalone");
  assert.equal(environmentPlatform({ platform: "fusion" }), "fusion");
});

test("cpqRestBase uses /rest/v19 for standalone and /cpq/rest/v19 for fusion", () => {
  assert.equal(cpqRestBase({ url: "https://acme.bigmachines.com/" }), "https://acme.bigmachines.com/rest/v19");
  assert.equal(cpqRestBase({ url: "https://acme.bigmachines.com", platform: "standalone" }), "https://acme.bigmachines.com/rest/v19");
  assert.equal(cpqRestBase({ url: "https://pod.fa.ocs.oraclecloud.com/", platform: "fusion" }), "https://pod.fa.ocs.oraclecloud.com/cpq/rest/v19");
  assert.equal(cpqRestBase({ url: "https://acme.bigmachines.com", restVersion: 17 }), "https://acme.bigmachines.com/rest/v17");
  assert.equal(cpqRestBase({ url: "https://pod.fa.ocs.oraclecloud.com", platform: "fusion", restVersion: 20 }), "https://pod.fa.ocs.oraclecloud.com/cpq/rest/v20");
});

test("validateEnvironment accepts a valid fusion environment without a username", () => {
  const errors = validateEnvironment({
    name: "DEV1",
    type: "non-prod",
    platform: "fusion",
    url: "https://pod.fa.ocs.oraclecloud.com",
    oauthTokenUrl: "https://idcs-example.identity.oraclecloud.com:443/oauth2/v1/token",
    oauthClientId: "client-123",
    oauthScope: "urn:opc:resource:fusion:pod-dev1:cpq/",
  });
  assert.deepEqual(errors, []);
});

test("validateEnvironment rejects a fusion environment missing OAuth fields or using insecure token URL", () => {
  const missing = validateEnvironment({ name: "DEV1", type: "non-prod", platform: "fusion", url: "https://pod.fa.ocs.oraclecloud.com" });
  assert.ok(missing.some((e) => /OAuth Token URL/i.test(e)));
  assert.ok(missing.some((e) => /OAuth Client ID/i.test(e)));
  assert.ok(missing.some((e) => /OAuth Scope/i.test(e)));

  const insecure = validateEnvironment({
    name: "DEV1",
    type: "non-prod",
    platform: "fusion",
    url: "https://pod.fa.ocs.oraclecloud.com",
    oauthTokenUrl: "http://idcs-example.identity.oraclecloud.com/oauth2/v1/token",
    oauthClientId: "client-123",
    oauthScope: "urn:opc:resource:fusion:pod-dev1:cpq/",
  });
  assert.ok(insecure.some((e) => /https:\/\//i.test(e)));
});

test("parseCustomers preserves fusion platform and OAuth fields", () => {
  const { customers, errors } = parseCustomers([
    {
      name: "Acme",
      environments: [
        {
          name: "DEV1",
          type: "non-prod",
          platform: "fusion",
          url: "https://pod.fa.ocs.oraclecloud.com",
          oauthTokenUrl: "https://idcs-example.identity.oraclecloud.com:443/oauth2/v1/token",
          oauthClientId: "client-123",
          oauthScope: "urn:opc:resource:fusion:pod-dev1:cpq/",
        },
      ],
    },
  ]);
  assert.deepEqual(errors, []);
  const env = customers[0].environments[0];
  assert.equal(env.platform, "fusion");
  assert.equal(env.oauthTokenUrl, "https://idcs-example.identity.oraclecloud.com:443/oauth2/v1/token");
  assert.equal(env.oauthClientId, "client-123");
  assert.equal(env.oauthScope, "urn:opc:resource:fusion:pod-dev1:cpq/");
  assert.equal(env.username, "");
});
