import { isReadOnly } from "../../src/shared/environments.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Environment } from "../../src/shared/environments.ts";
import {
  commerceProcessesOf,
  defaultCommerceProcess,
  detectEnvironment,
  environmentFolderName,
  environmentKey,
  markerFor,
  parseCustomers,
  parseMarker,
  validateEnvironment,
} from "../../src/shared/environments.ts";

const dev: Environment = { name: "DEV", type: "non-prod", url: "https://acme-dev.example.com", username: "ramandeep" };
const prod: Environment = { name: "PROD", type: "prod", url: "https://acme.example.com", username: "ramandeep" };

test("parseCustomers keeps valid customers and reports invalid entries", () => {
  const { customers, errors } = parseCustomers([
    { name: "Acme", environments: [dev, prod] },
    { name: "", environments: [] },
    { name: "Globex", environments: [{ name: "DEV", type: "weird", url: "x", username: "u" }, dev] },
    "nonsense",
  ]);
  assert.deepEqual(customers.map((c) => c.name), ["Acme", "Globex"]);
  assert.equal(customers[0].environments.length, 2);
  assert.equal(customers[1].environments.length, 1, "the environment with an unknown type is dropped");
  assert.equal(errors.length, 3);
});

test("parseCustomers tolerates non-array input", () => {
  assert.deepEqual(parseCustomers(undefined), { customers: [], errors: [] });
  assert.equal(parseCustomers({}).errors.length, 1);
});

test("validateEnvironment checks name, type, url and username", () => {
  assert.deepEqual(validateEnvironment(dev), []);
  assert.ok(validateEnvironment({ ...dev, name: " " }).length > 0);
  assert.ok(validateEnvironment({ ...dev, url: "not a url" }).length > 0);
  assert.ok(validateEnvironment({ ...dev, url: "ftp://x.example.com" }).length > 0);
  assert.ok(validateEnvironment({ ...dev, type: "staging" }).length > 0);
  assert.ok(validateEnvironment({ ...dev, username: "" }).length > 0);
});

test("folder names are safe for the file system", () => {
  assert.equal(environmentFolderName("Acme / North: Corp"), "Acme - North- Corp");
  assert.equal(environmentFolderName("  TEST1 "), "TEST1");
});

test("environmentKey identifies a customer environment (used for the stored password)", () => {
  assert.equal(environmentKey("Acme", "DEV"), "Acme/DEV");
});

test("detectEnvironment reads <workspace>/<customer>/<environment>/ from a file path", () => {
  const customers = [{ name: "Acme", environments: [dev, prod] }];
  const hit = detectEnvironment("/ws/Acme/PROD/developerTools/bmlLibrary/a/a.bml", ["/ws"], customers);
  assert.equal(hit?.customer.name, "Acme");
  assert.equal(hit?.environment.type, "prod");
  assert.equal(detectEnvironment("/ws/acme/dev/x.bml", ["/ws"], customers)?.environment.name, "DEV", "folder names match case-insensitively");
  assert.equal(detectEnvironment("/ws/Other/DEV/x.bml", ["/ws"], customers), null);
  assert.equal(detectEnvironment("/elsewhere/Acme/DEV/x.bml", ["/ws"], customers), null);
});

test("markers round-trip and reject garbage", () => {
  const marker = markerFor("Acme", dev);
  assert.deepEqual(parseMarker(JSON.stringify(marker)), { customer: "Acme", environment: "DEV" });
  assert.equal(parseMarker("{ nope"), null);
  assert.equal(parseMarker("{}"), null);
});

test("commerce process configs preserve friendly labels and default flag", () => {
  const raw = [
    {
      name: "Acme",
      environments: [
        {
          ...dev,
          commerceProcesses: [
            { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", label: "Default", isDefault: false },
            { processVarName: "oraclecpqo_bmClone_1", transactionVarName: "transaction", transactionLineVarName: "transactionLine", label: "Division B", isDefault: true },
          ],
        },
      ],
    },
  ];
  const { customers, errors } = parseCustomers(raw);
  assert.equal(errors.length, 0);
  const env = customers[0].environments[0];
  const procs = commerceProcessesOf(env);
  assert.equal(procs[0].label, "Default");
  assert.equal(procs[1].label, "Division B");
  assert.equal(defaultCommerceProcess(env).processVarName, "oraclecpqo_bmClone_1");
});

test("a commerce process listed twice in settings is read once", () => {
  const row = { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine" };
  const { customers } = parseCustomers([{ name: "Acme", environments: [{ ...dev, commerceProcesses: [row, { ...row, transactionVarName: "quote" }] }] }]);
  assert.deepEqual(customers[0].environments[0].commerceProcesses, [row]);
});

test("defaultCommerceProcess falls back to the first process when none is flagged default", () => {
  assert.equal(defaultCommerceProcess(dev).processVarName, "oraclecpqo");
});

test("the REST version is read from the settings, and an unusable one is ignored", () => {
  const read = (restVersion: unknown): number | undefined =>
    parseCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://x.example.com", username: "u", restVersion }] }]).customers[0].environments[0].restVersion;
  assert.equal(read(18), 18);
  for (const bad of ["18", 18.5, 0, -1, null, undefined]) assert.equal(read(bad), undefined);
});

test("the mode is read from the settings, and anything but read-write makes the environment read-only", () => {
  const read = (mode?: unknown) => parseCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://x.example.com", username: "u", ...(mode === undefined ? {} : { mode }) }] }]);
  const isLocked = (mode?: unknown): boolean => isReadOnly(read(mode).customers[0].environments[0]);
  assert.deepEqual([isLocked(), isLocked("read-write"), isLocked("read-only")], [false, false, true]);
  assert.deepEqual([read().errors, read("read-write").errors, read("read-only").errors], [[], [], []]);
  for (const typo of ["readonly", "Read-Write", "", null, true]) {
    assert.equal(isLocked(typo), true, String(typo));
    assert.match(read(typo).errors[0], /is read-only/);
  }
});
