// The New Library page from the first look to the created files, and the AI description before the first Save or Deploy.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { env, output, read, reset, root, seen, setting, write } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { libraryHeader } from "../../src/shared/library-header.ts";
import { normalizePath } from "../../src/shared/pathing.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { AiDescriptions } = await import("../../src/client/ai-description.ts");
const { newVersions } = await import("../helpers/versions.ts");
const { newLibrary } = await import("../../src/client/commands/new-library.ts");

const service = new EnvironmentService({ get: async () => undefined } as never, output);
const memento = () => {
  const store = new Map<string, unknown>();
  return { get: (key: string, fallback?: unknown) => store.get(key) ?? fallback, update: async (key: string, value: unknown) => void store.set(key, value) } as never;
};
let aiDescriptions = new AiDescriptions(memento(), memento(), output);
const open = (preset?: Parameters<typeof newLibrary>[1]): OpenPage => {
  newLibrary({ service, output, aiDescriptions, versions: newVersions() }, preset);
  return seen.pages[seen.pages.length - 1];
};
const closeAll = async (): Promise<void> => {
  for (const page of seen.pages) if (page.isOpen) await page.send({ type: "cancel" });
};
const typed = { kind: "util", environment: "Acme / DEV", name: "Calc Line Total", description: "Adds up the lines.", aiDescription: false, varName: "", ownVarName: false, author: "Jane Doe" };
const util = "developerTools/bmlLibrary/calcLineTotal/calcLineTotal";

beforeEach(() => {
  reset();
  aiDescriptions = new AiDescriptions(memento(), memento(), output);
});
afterEach(closeAll);

describe("New Library page", () => {
  it("creates the script with its header and metadata, opens it and saves the author", async () => {
    const page = open();
    await page.send({ type: "create", form: typed });
    assert.match(read(`${util}.bml`), /^\/\*+\nLibrary: +Calc Line Total \(calcLineTotal\)\nAuthor: +Jane Doe\n/);
    const meta = JSON.parse(read(`${util}-meta.json`));
    assert.deepEqual([meta.name, meta.variableName, meta.description], ["Calc Line Total", "calcLineTotal", "Adds up the lines."]);
    assert.equal(setting("authorName"), "Jane Doe");
    assert.deepEqual(seen.opened.map(normalizePath), [normalizePath(join(env, `${util}.bml`))]);
    assert.equal(page.isOpen, false);
  });

  it("suggests the variable name while the library name is typed, until the user writes their own", async () => {
    const page = open();
    await page.send({ type: "input", form: typed });
    assert.deepEqual(page.posted, [{ type: "suggest", varName: "calcLineTotal" }]);
    const own = { ...typed, name: "Other", varName: "mine", ownVarName: true };
    await page.send({ type: "input", form: own });
    assert.equal(page.posted.length, 1);
    await page.send({ type: "create", form: own });
    assert.ok(existsSync(join(env, "developerTools/bmlLibrary/mine/mine.bml")));
  });

  it("starts from an Explorer group with kind, environment and process filled in, and lists only selected processes", async () => {
    const page = open({ kind: "commerce", root: env, customerName: "Acme", environmentName: "DEV", process: "gamma" });
    assert.match(page.html(), /<option value="commerce" selected>/);
    assert.match(page.html(), /<option value="gamma" selected>/);
    assert.doesNotMatch(page.html(), /beta/);
    await page.send({ type: "create", form: { ...typed, kind: "commerce", process: "gamma" } });
    assert.ok(existsSync(join(env, "commerceAndDocuments/processDefinition/gamma/transaction/libraries/calcLineTotal_c/calcLineTotal_c.bml")));
  });

  it("keeps everything typed and says what is wrong", async () => {
    const page = open();
    const cases: [object, RegExp, string][] = [
      [{ name: " " }, /Enter a library name/, "name"],
      [{ description: "" }, /Enter a description/, "description"],
      [{ varName: "return", ownVarName: true }, /reserved word/, "varName"],
      [{ author: "" }, /Enter your name/, "author"],
    ];
    for (const [change, message, field] of cases) {
      await page.send({ type: "create", form: { ...typed, ...change } });
      assert.match(page.html(), message);
      assert.match(page.html(), new RegExp(`data-focus="${field}"`));
    }
    assert.match(page.html(), /value="Calc Line Total"/);
    write(`${util}.bml`, "return 1;\n");
    await page.send({ type: "create", form: typed });
    assert.match(page.html(), /already exists/);
    assert.equal(read(`${util}.bml`), "return 1;\n");
    assert.equal(page.isOpen, true);
  });

  it("escapes what was typed and ignores values of the wrong type", async () => {
    const page = open();
    await page.send({ type: "redraw", form: { ...typed, name: `"><script>x`, kind: "other", description: 5 }, focus: "kind" });
    assert.match(page.html(), /value="&quot;&gt;&lt;script&gt;x"/);
    assert.match(page.html(), /<option value="util" selected>/);
  });

  it("shows the same page again instead of a second one, with the text still there", async () => {
    const page = open();
    await page.send({ type: "input", form: typed });
    newLibrary({ service, output, aiDescriptions, versions: newVersions() });
    assert.deepEqual([seen.pages.length, page.shown], [1, 2]);
    newLibrary({ service, output, aiDescriptions, versions: newVersions() }, { kind: "commerce", root: env, customerName: "Acme", environmentName: "DEV" });
    assert.match(page.html(), /value="Calc Line Total"/);
    assert.match(page.html(), /value="calcLineTotal_c"/);
  });

  it("still has the typed text after another tab was in front", async () => {
    const page = open();
    await page.send({ type: "input", form: typed });
    await page.view(false);
    await page.view(true);
    assert.match(page.html(), /value="Calc Line Total"/);
    assert.match(page.html(), />Adds up the lines\.</);
  });

  it("puts the library in the workspace folder when no environment has a folder, and says so", async () => {
    rmSync(env, { recursive: true, force: true });
    const page = open();
    assert.match(page.html(), /No environment folder found/);
    await page.send({ type: "create", form: { ...typed, environment: "" } });
    assert.ok(existsSync(join(root, `${util}.bml`)));
  });
});

describe("AI description before the first Save or Deploy", () => {
  const path = join(env, `${util}.bml`);
  const header = libraryHeader({ name: "Calc Line Total", varName: "calcLineTotal", author: "a", description: "Adds up the lines.", now: new Date() });
  const create = async (aiDescription: boolean): Promise<void> => {
    await open().send({ type: "create", form: { ...typed, aiDescription } });
    write(`${util}.bml`, `${header}return 1;\n`);
    Object.assign(seen, { aiMode: "ask", pick: "Model", reply: "Description: Returns the\n total.", accept: "Use This Description" });
  };
  const descriptions = (): string[] => [/Description: (.*)/.exec(read(`${util}.bml`))?.[1] ?? "", JSON.parse(read(`${util}-meta.json`)).description];

  it("changes the header and the metadata when the user accepts it, and asks only once", async () => {
    await create(true);
    await aiDescriptions.beforePublish(path);
    assert.deepEqual(descriptions(), ["Returns the total.", "Returns the total."]);
    assert.match(seen.prompts[0], /return 1;/);
    await aiDescriptions.beforePublish(path);
    assert.equal(seen.prompts.length, 1);
  });

  it("sends nothing without the tick", async () => {
    await create(false);
    await aiDescriptions.beforePublish(path);
    assert.deepEqual([seen.prompts, descriptions()[0]], [[], "Adds up the lines."]);
  });

  it("keeps the user's description when the text, the model or the request is refused", async () => {
    for (const change of [{ accept: undefined }, { pick: "Keep my description" }, { reply: new Error("offline") }, { reply: "  " }, { aiMode: "never" }]) {
      await closeAll();
      reset();
      await create(true);
      Object.assign(seen, change);
      await aiDescriptions.beforePublish(path);
      assert.deepEqual(descriptions(), ["Adds up the lines.", "Adds up the lines."], JSON.stringify(change));
    }
  });

  it("waits until the script has code", async () => {
    await create(true);
    write(`${util}.bml`, header);
    await aiDescriptions.beforePublish(path);
    assert.equal(seen.prompts.length, 0);
    write(`${util}.bml`, `${header}return 1;\n`);
    await aiDescriptions.beforePublish(path);
    assert.equal(seen.prompts.length, 1);
  });
});
