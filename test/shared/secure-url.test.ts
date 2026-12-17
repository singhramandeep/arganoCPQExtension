import { test } from "node:test";
import assert from "node:assert/strict";
import { isSecureCpqUrl, validateEnvironment } from "../../src/shared/environments.ts";

test("https URLs are accepted", () => {
  assert.equal(isSecureCpqUrl("https://acme-dev.example.com"), true);
  assert.deepEqual(validateEnvironment({ name: "DEV", type: "non-prod", username: "u", url: "https://acme-dev.example.com" }), []);
});

test("plain http to a remote host is refused, because Basic auth would expose the password", () => {
  assert.equal(isSecureCpqUrl("http://acme-dev.example.com"), false);
  const errors = validateEnvironment({ name: "DEV", type: "non-prod", username: "u", url: "http://acme-dev.example.com" });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /https:\/\//);
});

test("http to this machine stays allowed for local test servers", () => {
  assert.equal(isSecureCpqUrl("http://localhost:8080"), true);
  assert.equal(isSecureCpqUrl("http://127.0.0.1"), true);
  assert.equal(isSecureCpqUrl("http://[::1]:3000"), true);
});

test("other schemes and invalid URLs are refused", () => {
  assert.equal(isSecureCpqUrl("ftp://acme.example.com"), false);
  assert.equal(isSecureCpqUrl("not a url"), false);
  assert.deepEqual(validateEnvironment({ name: "DEV", type: "non-prod", username: "u", url: "not a url" }), ["URL is not valid."]);
});
