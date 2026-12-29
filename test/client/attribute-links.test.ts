// What the links of an attribute hover do: find the environment of the script, and find an attribute in its saved file.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { env, output, reset, root, script, seen } from "../helpers/vscode-stub.ts";
import { savedAttributeLine } from "../../src/shared/attributes.ts";

const { resolveSelectedEnvironment } = await import("../../src/client/choose-environment.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
beforeEach(reset);

test("a fetch link uses the configured environment of its script and asks nothing", async () => {
  const selected = await resolveSelectedEnvironment(service, output, { scriptPath: join(env, script("alpha", "one_c")) });
  assert.deepEqual([selected?.customer, selected?.environment.name, selected?.environment.url], ["Acme", "DEV", "https://dev.example.com"]);
  assert.deepEqual(seen.messages, []);
});

test("a fetch link of a script outside every configured environment is refused with a message", async () => {
  assert.equal(await resolveSelectedEnvironment(service, output, { scriptPath: join(root, "loose.bml") }), null);
  assert.deepEqual(seen.messages, ["The requested CPQ environment is not configured."]);
});

const attribute = (variableName: string, label = "") => ({ variableName, label, menuItems: [{ value: "A", displayText: "A" }] });
const savedText = JSON.stringify(
  { processVarName: "alpha", transaction: [attribute("discount", 'Says "transactionLine": ['), attribute("size_t")], transactionLine: [attribute("discount"), attribute("size_l")] },
  null,
  2,
);

test("a saved attribute is found in its own document, also when both documents have the name", () => {
  const lines = savedText.split("\n");
  const first = lines.findIndex((l) => l.includes('"variableName": "discount"'));
  const last = lines.map((l) => l.includes('"variableName": "discount"')).lastIndexOf(true);
  assert.notEqual(first, last);
  assert.equal(savedAttributeLine(savedText, "discount", "mainDocAttributes"), first);
  assert.equal(savedAttributeLine(savedText, "discount", "subDocAttributes"), last);
  assert.equal(savedAttributeLine(savedText.replaceAll("\n", "\r\n"), "discount", "subDocAttributes"), last);
});

test("an attribute that is no longer in the saved file has no line", () => {
  assert.equal(savedAttributeLine(savedText, "gone_t", "mainDocAttributes"), null);
  assert.equal(savedAttributeLine(savedText, "size_l", "mainDocAttributes"), null);
});
