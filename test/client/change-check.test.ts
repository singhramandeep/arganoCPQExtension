// What happens before a change on a CPQ site, for an environment that is Read-only or not in the settings any more.

import { env, output, reset, script, write } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const { stopForChange } = await import("../../src/client/change-check.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { publishBmlCommand } = await import("../../src/client/commands/publish.ts");
const { Uri, window } = await import("vscode");

const messages: string[] = [];
const passwords: string[] = [];

function serviceWith(found: object | null): InstanceType<typeof EnvironmentService> {
  const service = new EnvironmentService({} as never, output);
  const { detect } = service;
  return Object.assign(service, {
    detect: (path: string) => {
      const place = detect.call(service, path);
      return place === null ? null : { ...place, environment: { ...place.environment, ...found } };
    },
    findEnvironment: (customer: string, name: string) => (found === null ? null : { customer, environment: { name, type: "non-prod", url: "https://dev.example.com", ...found } }),
    getPassword: async () => void passwords.push("read"),
  }) as never;
}

beforeEach(() => {
  reset();
  messages.length = passwords.length = 0;
  Object.assign(window, { showWarningMessage: async (text: string) => void messages.push(text), showInputBox: async () => void passwords.push("asked") });
});

test("a Read-only environment says so before a password is read or asked", async () => {
  const path = write(script("alpha", "price"), "return 1;");
  assert.ok(path.startsWith(env));
  for (const action of ["save", "deploy"] as const) await publishBmlCommand(action, { service: serviceWith({ mode: "read-only" }) } as never, Uri.file(path));
  assert.deepEqual(passwords, []);
  assert.equal(messages.length, 2);
  for (const message of messages) assert.match(message, /^Not sent: Acme \/ DEV is read-only/);
});

test("an environment that may be changed goes on to the password", async () => {
  const path = write(script("alpha", "price"), "return 1;");
  await publishBmlCommand("save", { service: serviceWith({ mode: "read-write" }) } as never, Uri.file(path));
  assert.deepEqual([messages, passwords], [[], ["read", "asked"]]);
});

test("nothing is sent to an environment that left the settings while a question was open", () => {
  assert.equal(stopForChange(serviceWith(null), "Acme", "DEV", () => ["save"]), true);
  assert.deepEqual(messages, ["Not sent: Acme / DEV is not in your settings any more."]);
  assert.equal(stopForChange(serviceWith({}), "Acme", "DEV", () => ["save"]), false);
});
