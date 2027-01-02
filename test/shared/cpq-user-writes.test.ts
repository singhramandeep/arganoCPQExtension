// What is taken from CPQ's answer to a refused change. The requests themselves are in test/client/change-user.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { explanationOf, groupWrite, oauthClientIdOf, permissionsWrite, phoneOf } from "../../src/shared/cpq-user-writes.ts";

test("the reason of a refusal is its detail, its title or its plain words, never a web page", () => {
  assert.equal(explanationOf('{"title": "Bad Request", "detail": "Too short"}'), "Too short");
  assert.equal(explanationOf('{"title": "Bad Request", "detail": ""}'), "Bad Request");
  assert.equal(explanationOf("Too short"), "Too short");
  for (const nothing of ["", "{}", "null", "[]", " <html>Login</html>"]) assert.equal(explanationOf(nothing), "", nothing);
});

test("a password is removed in each way that a text can write it, also where the text is cut", () => {
  const password = `Ab"<c>&'/$1.(x`;
  const answers = [password, JSON.stringify({ detail: `no: ${password}` }), `no ${JSON.stringify(password)}`, "no Ab&quot;&lt;c&gt;&amp;&#39;/$1.(x", `no ${encodeURIComponent(password)}`, `${"x".repeat(295)}${password}`];
  for (const answer of answers) assert.doesNotMatch(explanationOf(answer, password), /Ab|1\.\(x/, answer);
});

test("a short password is removed as a word, so that other words do not show what it is", () => {
  assert.equal(explanationOf("A password needs a digit; 'a' has none", "a"), "(password) password needs (password) digit; '(password)' has none");
});

test("a login is one part of the address and of the body", () => {
  const { url } = groupWrite({ url: "https://acme.example.com" }, { company: "globex", login: "a/b" }, { company: "_host", variableName: "s p" }, true);
  assert.equal(url, "https://acme.example.com/rest/v19/companies/_host/groups/s%20p/users");
});

test("details without a phone or a client say so", () => {
  assert.deepEqual([phoneOf({}), phoneOf({ phone: null }), phoneOf({ phone: "555-0100" })], [null, "", "555-0100"]);
  assert.deepEqual([oauthClientIdOf({}), oauthClientIdOf({ oauthClientId: "client-77" })], [null, "client-77"]);
});

test("a permission without access is left out of what is sent", () => {
  const permission = (variableName: string, hasAccess: boolean) => ({ type: "productFamily", variableName, name: null, hasAccess });
  const { body } = permissionsWrite({ url: "https://acme.example.com" }, { company: "_host", login: "a" }, [permission("one", true), permission("two", false)]);
  assert.deepEqual(body, { items: [{ type: "productFamily", variableName: "one", hasAccess: true }] });
});
