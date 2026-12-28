// Generate / Update Metadata on real files: from the menus, from the old command names and from the Metadata panel.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import { metadataFormHtml } from "../../src/client/webviews/metadata-html.ts";
import { createMetaTemplate } from "../../src/shared/meta.ts";
import { buildMetaPanelModel } from "../../src/shared/meta-panel-model.ts";
import { scriptTargetOf } from "../../src/shared/pathing.ts";

const vscode = await import("vscode");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { registerMetaCommands } = await import("../../src/client/commands/meta-commands.ts");
const { handleMetadataFormMessage } = await import("../../src/client/metadata-form.ts");

const service = new EnvironmentService({ get: async () => undefined } as never, output);
registerMetaCommands({ subscriptions: [] } as never, output, service);

const NEW = "argano.bml.generateOrUpdateMetadata";
const CODE = "developerTools/bmlLibrary/calc/calc.bml";
const META = "developerTools/bmlLibrary/calc/calc-meta.json";
const run = (command: string, target: unknown): Thenable<unknown> => vscode.commands.executeCommand(command, target);
const meta = (): Record<string, any> => JSON.parse(read(META));

beforeEach(reset);

for (const command of [NEW, "argano.bml.generateMetadata", "argano.bml.regenerateMetadata"]) {
  test(`${command} creates the metadata file, and a second run updates it and keeps what the user wrote`, async () => {
    const path = write(CODE, "return price * 2;\n");
    await run(command, { path });
    assert.deepEqual(meta().parameters.map((p: { name: string }) => p.name), ["price"]);
    write(META, JSON.stringify({ ...meta(), name: "My calc", description: "By hand.", parameters: [{ name: "price", type: "Float" }] }));
    write(CODE, "return price * util.rate(region);\n");
    await run(command, vscode.Uri.file(path));
    const { name, description, parameters, libraryFunctions } = meta();
    assert.deepEqual([name, description, libraryFunctions], ["My calc", "By hand.", ["util.rate"]]);
    assert.deepEqual(parameters, [{ name: "price", type: "Float" }, { name: "region", type: "String" }]);
  });
}

test("a metadata file that cannot be read is not overwritten, and the user gets a message", async () => {
  const path = write(CODE, "return 1;\n");
  write(META, '{ "name": "half');
  await run(NEW, path);
  assert.equal(read(META), '{ "name": "half');
  assert.match(seen.messages.join("\n"), /cannot be read.*not changed/i);
});

test("a script of a process that is not selected gets no metadata", async () => {
  const path = write(script("beta", "hidden_c"), "return 1;\n");
  await run(NEW, { path });
  assert.equal(existsSync(path.replace(/\.bml$/, "-meta.json")), false);
  assert.equal(seen.messages.length, 1);
});

test("text typed in the Metadata panel is saved before the update", async () => {
  const path = write(CODE, "return util.rate(1);\n");
  write(META, JSON.stringify({ ...createMetaTemplate("util", "calc", "calc"), libraryFunctions: [] }));
  const target = scriptTargetOf(path);
  assert.ok(target);
  const webview = { postMessage: async () => true } as never;
  // The panel does not wait for one message before it handles the next.
  await Promise.all([{ type: "setFields", fields: { description: "Typed just now." } }, { type: "generate" }].map((m) => handleMetadataFormMessage(target, m, webview, output, service)));
  assert.equal(meta().description, "Typed just now.");
  assert.deepEqual(meta().libraryFunctions, ["util.rate"]);
});

test("the button in the panel sends the text that is still being typed, then the update", () => {
  const template = createMetaTemplate("util", "calc", "calc");
  const html = metadataFormHtml({ meta: template, kind: "util", codePath: join(env, CODE), model: buildMetaPanelModel({ meta: template, kind: "util", source: "", libraries: [] }), link: null, isLeftOut: false, place: null, nonce: "n", cspSource: "c" });
  assert.match(html, /<button type="button" data-action="generate">Generate \/ Update Metadata<\/button>/);

  const listeners: Record<string, (event: unknown) => void> = {};
  const sent: Record<string, unknown>[] = [];
  const element = { textContent: "", className: "", dataset: { script: "s" } };
  const pageScript = /<script[^>]*>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  const listen = (type: string, listener: (event: unknown) => void) => void (listeners[type] ??= listener);
  new Function("acquireVsCodeApi", "document", "window", pageScript)(
    () => ({ postMessage: (m: Record<string, unknown>) => sent.push(m) }),
    { addEventListener: listen, getElementById: (id: string) => (id === "panel-metadata" ? null : element), querySelectorAll: () => [] },
    { addEventListener: () => undefined },
  );
  const field = { id: "description", value: "Half a sen", isConnected: true, closest: (selector: string) => (selector === "#fields" ? {} : null) };
  const click = { target: { closest: () => ({ disabled: false, dataset: { action: "generate" } }) } };
  listeners.input({ target: field });
  listeners.click(click);
  assert.deepEqual(sent.map((m) => [m.type, m.fields]), [["setFields", { description: "Half a sen" }], ["generate", undefined]]);
  listeners.click(click);
  assert.deepEqual(sent.map((m) => m.type), ["setFields", "generate", "generate"], "nothing is typed any more");
});
