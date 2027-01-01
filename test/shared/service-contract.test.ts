// Strict checks for the access service contract. Unknown fields must be refused at every level.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseActivityEvent,
  parseCheckWriteRequest,
  parseCheckWriteResponse,
  parseHost,
  parseMyActivityRequest,
  parseMyActivityResponse,
  parseRegisterRequest,
  parseRegisterResponse,
  parseReturnGenerationRequest,
  parseReturnGenerationResponse,
  parseSyncRequest,
  parseSyncResponse,
  parseTakeGenerationRequest,
  parseTakeGenerationResponse,
  splitEvents,
  type ContractResult,
} from "../../src/shared/service-contract.ts";
import { SCRIPT_TYPES, typeLabel } from "../../src/shared/script-types.ts";
import {
  checkWriteRequest,
  checkWriteResponse,
  myActivityRequest,
  myActivityResponse,
  registerRequest,
  registerResponse,
  returnGenerationRequest,
  returnGenerationResponse,
  syncRequest,
  syncResponse,
  takeGenerationRequest,
  takeGenerationResponse,
} from "./service-contract-examples.ts";

type Parser = (raw: unknown) => ContractResult<unknown>;

const examples: { name: string; parse: Parser; value: unknown }[] = [
  { name: "ext_register request", parse: parseRegisterRequest, value: registerRequest },
  { name: "ext_register response", parse: parseRegisterResponse, value: registerResponse },
  { name: "ext_sync request", parse: parseSyncRequest, value: syncRequest },
  { name: "ext_sync response", parse: parseSyncResponse, value: syncResponse },
  { name: "ext_check_write request", parse: parseCheckWriteRequest, value: checkWriteRequest },
  { name: "ext_check_write response", parse: parseCheckWriteResponse, value: checkWriteResponse },
  { name: "ext_take_generation request", parse: parseTakeGenerationRequest, value: takeGenerationRequest },
  { name: "ext_take_generation response", parse: parseTakeGenerationResponse, value: takeGenerationResponse },
  { name: "ext_return_generation request", parse: parseReturnGenerationRequest, value: returnGenerationRequest },
  { name: "ext_return_generation response", parse: parseReturnGenerationResponse, value: returnGenerationResponse },
  { name: "ext_my_activity request", parse: parseMyActivityRequest, value: myActivityRequest },
  { name: "ext_my_activity response", parse: parseMyActivityResponse, value: myActivityResponse },
];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Every object in the tree, with its path. */
function* objectsIn(value: unknown, path: string): Generator<{ path: string; object: Record<string, unknown> }> {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) yield* objectsIn(value[i], `${path}[${i}]`);
    return;
  }
  if (typeof value === "object" && value !== null) {
    const object = value as Record<string, unknown>;
    yield { path, object };
    for (const [key, child] of Object.entries(object)) yield* objectsIn(child, `${path}.${key}`);
  }
}

test("every example passes its check", () => {
  for (const example of examples) {
    const result = example.parse(example.value);
    assert.equal(result.ok, true, `${example.name}: ${result.ok ? "" : result.problem}`);
    if (result.ok) assert.deepEqual(result.value, example.value, example.name);
  }
});

test("unknown fields are refused at every level of every example", () => {
  for (const example of examples) {
    for (const { path, object } of objectsIn(example.value, example.name)) {
      const broken = clone(example.value);
      let cursor: unknown = broken;
      const parts = path === example.name ? [] : path.slice(example.name.length + 1).split(/\.|\[|\]/).filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        cursor = /^\d+$/.test(part) ? (cursor as unknown[])[Number(part)] : (cursor as Record<string, unknown>)[part];
      }
      (cursor as Record<string, unknown>).notInContract = "x";
      const result = example.parse(broken);
      assert.equal(result.ok, false, `${path} should refuse notInContract`);
      if (!result.ok) {
        assert.match(result.problem, /unknown field 'notInContract'/);
        assert.equal(result.problem.includes("x"), false, "refusal must not repeat the field value");
      }
      void object;
    }
  }
});

test("requests refuse an IP address or person ID field", () => {
  for (const [field, parse, base] of [
    ["ip", parseRegisterRequest, registerRequest],
    ["ipAddress", parseSyncRequest, syncRequest],
    ["personId", parseCheckWriteRequest, checkWriteRequest],
    ["person", parseTakeGenerationRequest, takeGenerationRequest],
    ["userId", parseMyActivityRequest, myActivityRequest],
  ] as const) {
    const raw = { ...clone(base), [field]: "should-not-appear-in-problem" };
    const result = parse(raw);
    assert.equal(result.ok, false, field);
    if (!result.ok) {
      assert.match(result.problem, new RegExp(`unknown field '${field}'`));
      assert.equal(result.problem.includes("should-not-appear-in-problem"), false);
    }
  }
});

test("made-up code, prompt, path, password and error text are refused as event fields", () => {
  const event = clone(syncRequest.events[0]);
  for (const field of ["code", "prompt", "path", "password", "error", "errorText", "searchText"]) {
    const raw = { ...event, [field]: "secret-value-must-not-leak" };
    const result = parseActivityEvent(raw, "event");
    assert.equal(result.ok, false, field);
    if (!result.ok) {
      assert.match(result.problem, /unknown field/);
      assert.equal(result.problem.includes("secret-value-must-not-leak"), false);
    }
  }
});

const eventWith = (index: number, change: Record<string, unknown>): unknown => ({ ...clone(syncRequest.events[index]), ...change });
const isTaken = (index: number, change: Record<string, unknown>): boolean => parseActivityEvent(eventWith(index, change), "event").ok;

test("a script name may have a slash, as rule names of CPQ do, but may not be a file path", () => {
  for (const scriptName of ["Price / Discount", "A\\B", "priceCheck_c"]) assert.equal(isTaken(0, { scriptName }), true, scriptName);
  for (const scriptName of ["C:\\work\\a", "/home/a", "\\\\server\\a", "Acme/DEV/a.bml"]) assert.equal(isTaken(0, { scriptName }), false, scriptName);
});

test("free text does not fit in any field that is a code", () => {
  const oracleError = "ORA-00942: table ACME_PRICES does not exist";
  const prompt = "fix this: x = 1; return x;";
  for (const text of [oracleError, prompt]) {
    for (const field of ["reason", "action", "scriptType"]) assert.equal(isTaken(0, { [field]: text }), false, `${field}: ${text}`);
    for (const field of ["tool", "model"]) assert.equal(isTaken(2, { [field]: text }), false, `${field}: ${text}`);
  }
  assert.equal(isTaken(0, { reason: "readOnly", result: "refused" }), true);
});

test("every script type of the extension can be sent", () => {
  for (const type of SCRIPT_TYPES) assert.equal(isTaken(0, { scriptType: typeLabel(type) }), true, typeLabel(type));
});

test("one bad event does not hold back the others", () => {
  const { good, badCount } = splitEvents([eventWith(0, {}), eventWith(0, { code: "x = 1;" }), null, eventWith(3, {})]);
  assert.deepEqual(good.map((event) => event.type), ["action", "active"]);
  assert.equal(badCount, 2);
});

test("times and counts that cannot be right are refused", () => {
  assert.equal(isTaken(1, { hour: "2027-01-01T09:17:00.000Z" }), false);
  assert.equal(isTaken(3, { minute: "2027-01-01T09:00:33.000Z" }), false);
  assert.equal(isTaken(1, { typedAdded: 9e14 }), false);
  assert.equal(parseMyActivityRequest({ ...myActivityRequest, from: "2027-02-01T00:00:00.000Z" }).ok, false);
});

test("an answer that contradicts itself is refused", () => {
  assert.equal(parseSyncResponse({ contract: 1, changed: true, access: null, refusedEvents: [] }).ok, false);
  assert.equal(parseSyncResponse({ ...clone(syncResponse), changed: false }).ok, false);
  assert.equal(parseMyActivityResponse({ ...clone(myActivityResponse), blocked: true }).ok, false);
  const emptyRule = { ...clone(syncResponse), access: { ...clone(syncResponse.access), rules: [{ who: "person", host: null }] } };
  assert.equal(parseSyncResponse(emptyRule).ok, false);
});

test("a host that is not lower case, or has a scheme, port or path, is refused", () => {
  assert.equal(parseHost("cpq.example.com").ok, true);
  assert.equal(parseHost(`${"a".repeat(60)}.${"b".repeat(60)}.com`).ok, true);
  for (const host of ["CPQ.Example.com", "https://cpq.example.com", "cpq.example.com:443", "cpq.example.com/rest", "cpq.example.com/"]) {
    const result = parseHost(host);
    assert.equal(result.ok, false, host);
  }
});

test("missing field, wrong type, text too long and list too long are refused", () => {
  const missing = clone(registerRequest) as unknown as Record<string, unknown>;
  delete missing.machineName;
  assert.equal(parseRegisterRequest(missing).ok, false);

  const wrongType = { ...clone(registerRequest), contract: "1" };
  assert.equal(parseRegisterRequest(wrongType).ok, false);

  const tooLong = { ...clone(registerRequest), name: "n".repeat(201) };
  const longResult = parseRegisterRequest(tooLong);
  assert.equal(longResult.ok, false);
  if (!longResult.ok) assert.match(longResult.problem, /too long/);

  const many = { ...clone(syncRequest), events: Array.from({ length: 501 }, (_, i) => ({
    ...clone(syncRequest.events[3]),
    id: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
  })) };
  const listResult = parseSyncRequest(many);
  assert.equal(listResult.ok, false);
  if (!listResult.ok) assert.match(listResult.problem, /too long/);
});

test("sync may return access null when nothing changed", () => {
  const result = parseSyncResponse({ contract: 1, changed: false, access: null, refusedEvents: [] });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.value.access, null);
});
