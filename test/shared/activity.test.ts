import assert from "node:assert/strict";
import { test } from "node:test";
import { actionEvent, ActionNotes, aiEvent, requestProblem, scriptOfPath, type EndedAction } from "../../src/shared/activity.ts";
import { parseActivityEvent } from "../../src/shared/service-contract.ts";

const SOURCE = { version: "0.1.129", editor: "vscode" } as const;
const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const ended = (change: Partial<EndedAction> = {}): EndedAction => ({
  action: "saveToServer",
  startedAt: NOW - 1_500,
  endedAt: NOW,
  result: "done",
  reason: null,
  place: { url: "https://CPQ.example.com/admin?user=jsmith", customer: "Acme", environment: "DEV" },
  script: { name: "taxRules", type: "Util Library" },
  ...change,
});

test("an event holds the host only, never the rest of the address", () => {
  const event = actionEvent(ended(), SOURCE);
  assert.equal(event.host, "cpq.example.com");
  assert.equal(event.durationMs, 1_500);
  assert.ok(parseActivityEvent(event).ok);
  assert.doesNotMatch(JSON.stringify(event), /jsmith|admin/);
});

test("a name that looks like a path, or a type of this site only, does not leave the computer, and the event is not lost", () => {
  const withPath = actionEvent(ended({ script: { name: "C:\\work\\acme\\x", type: null } }), SOURCE);
  assert.equal(withPath.scriptName, null);
  assert.ok(parseActivityEvent(withPath).ok);
  assert.equal(actionEvent(ended({ script: { name: "x", type: "Pricing Rule > Acme Special" } }), SOURCE).scriptType, "Unknown");
  assert.equal(aiEvent("reviewScript", "a model with spaces", NOW, SOURCE).model, null);
  assert.equal(aiEvent("reviewScript", "claude-haiku", NOW, SOURCE).model, "claude-haiku");
});

test("how an action ended", () => {
  const end = (run: (notes: ActionNotes) => void, thrown?: unknown) => {
    const notes = new ActionNotes();
    run(notes);
    return notes.end(thrown);
  };
  assert.deepEqual(end(() => undefined), { result: "done", reason: null });
  assert.deepEqual(end((n) => n.cancelled()), { result: "cancelled", reason: null });
  assert.deepEqual(end((n) => (n.cancelled(), n.asksCpq("https://x"))), { result: "done", reason: null }, "a closed question that did not stop the work");
  assert.deepEqual(end((n) => n.requestFailed("notFound")), { result: "done", reason: null }, "a second try succeeded");
  assert.deepEqual(end((n) => (n.requestFailed("signInFailed"), n.failed())), { result: "failed", reason: "signInFailed" });
  assert.deepEqual(end((n) => (n.failed("validationFailed"), n.failed())), { result: "failed", reason: "validationFailed" });
  assert.deepEqual(end((n) => (n.refused("environmentReadOnly"), n.failed())), { result: "refused", reason: "environmentReadOnly" });
  assert.deepEqual(end(() => undefined, new Error("x")), { result: "failed", reason: "other" });
  assert.deepEqual(end(() => undefined, new DOMException("stop", "AbortError")), { result: "cancelled", reason: null });
});

test("why a request did not succeed", () => {
  const withStatus = (status: number): Error => Object.assign(new Error(), { status });
  assert.equal(requestProblem(new TypeError("fetch failed")), "noConnection");
  assert.deepEqual([401, 403, 404, 500].map((status) => requestProblem(withStatus(status))), ["signInFailed", "signInFailed", "notFound", "cpqRefused"]);
  assert.equal(requestProblem("?"), "other");
});

test("the name and type of a script", () => {
  const env = "C:\\work\\Acme\\DEV";
  assert.deepEqual(scriptOfPath(`${env}\\developerTools\\bmlLibrary\\tax\\tax.bml`), { name: "tax", type: "Util Library" });
  assert.deepEqual(scriptOfPath(`${env}/commerceAndDocuments/processDefinition/p/transaction/libraries/price/price.bml`), { name: "price", type: "Commerce Library" });
  assert.deepEqual(scriptOfPath("/tmp/loose.BML"), { name: "loose", type: null });
  assert.equal(scriptOfPath(`${env}/notes.md`), null);
  assert.equal(scriptOfPath(`${env}/all-code/Commerce Process/Quote/Access Rule Action/Check.bml`)?.name, "Check");
});
