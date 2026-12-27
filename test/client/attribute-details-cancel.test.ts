// A cancelled Fetch Attribute Details saves nothing and is not a finished step. fetch is a local stub.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { output, preselected, read, reset, seen, write } from "../helpers/vscode-stub.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { fetchCommerceAttributeDetailsCommand } = await import("../../src/client/commands/fetch-attributes.ts");
const { commerceProcessesOf } = await import("../../src/shared/environments.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const realFetch = globalThis.fetch;
beforeEach(reset);
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a cancel in the last request saves nothing and does not count as finished", async () => {
  const { environment } = service.findEnvironment(preselected.customer, preselected.environmentName)!;
  const process = commerceProcessesOf(environment)[0];
  const path = `metadata/${process.processVarName}/attributes.json`;
  const menu = { variableName: "status_c", label: "Status", type: "Menu" };
  const before = JSON.stringify({ processVarName: process.processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [], transactionLine: [menu] });
  write("metadata/system-attributes.json", JSON.stringify({ systemAttributes: [{ variableName: "_flag", label: "", description: "", type: null }] }));
  write(path, before);
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    seen.cancel?.();
    throw new Error("aborted");
  }) as typeof fetch;
  let cancels = 0;
  assert.equal(await fetchCommerceAttributeDetailsCommand(service, output, preselected, { isPart: true, onCancel: () => cancels++ }), false, seen.messages.join());
  assert.equal(cancels, 1);
  assert.equal(requests, 1, seen.messages.join());
  assert.equal(read(path), before);
});
