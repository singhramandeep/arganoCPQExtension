// The rows of the Argano CPQ Explorer on real files, with a stand-in for the VS Code API.

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rmSync } from "node:fs";
import { env, output, preselected, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import { createZip } from "../../src/shared/zip.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { downloadEnvironmentCode } = await import("../../src/client/commands/download.ts");
const { ScriptSizes } = await import("../../src/client/script-sizes.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const resources = fileURLToPath(new URL("../../resources", import.meta.url));
const util = (name: string): string => `developerTools/bmlLibrary/${name}/${name}.bml`;

let undeployed: string[] = [];
const statuses = {
  shownStatus: async (path: string) => ({ mark: "", color: "green" as const, words: "Same as CPQ", tooltip: "Same as CPQ", undeployed: undeployed.some((name) => path.endsWith(`${name}.bml`)) }),
};
let tree = new BmlTreeDataProvider(service, output, resources, statuses);
type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;

function open(...path: string[]): Node {
  let node: Node | undefined;
  for (const label of path) {
    node = tree.getChildren(node).find((n) => n.label === label);
    assert.ok(node, `${label} is missing`);
  }
  assert.ok(node);
  return node;
}
const item = (...path: string[]) => tree.getTreeItem(open("Acme", "DEV", ...path));
const labels = (...path: string[]): string[] => tree.getChildren(open("Acme", "DEV", ...path)).map((n) => n.label);

beforeEach(() => {
  reset();
  undeployed = [];
  tree = new BmlTreeDataProvider(service, output, resources, statuses);
});

describe("script and line counts", () => {
  beforeEach(() => {
    write(util("one"), "x = 1;\n// why\n\n");
    write(util("two"), "/* a\n*/\nx = 1;\n");
    write(script("alpha", "three_c"), "x = 1;\n");
    write(script("gamma", "four_c"), "x = 1;\ny = 2;\n");
    write(script("beta", "hidden_c"), "x = 1;\n");
    write("scratch/loose.bml", "x = 1;\n");
    undeployed = ["one", "four_c", "hidden_c"];
  });

  it("are on the environment, BML, Util Libraries, Commerce and each process, without unselected processes and loose scripts", async () => {
    assert.equal((await item()).description, "non-prod · 4 scripts · 9 lines · 2 not deployed");
    assert.equal((await item("BML")).description, "4 scripts · 9 lines · 2 not deployed");
    assert.equal((await item("BML", "Util Libraries")).description, "2 scripts · 6 lines · 1 not deployed");
    assert.equal((await item("BML", "Commerce")).description, "2 scripts · 3 lines · 1 not deployed");
    assert.equal((await item("BML", "Commerce", "alpha")).description, "1 script · 1 line");
    assert.deepEqual(labels("BML", "Commerce"), ["alpha", "gamma"]);
  });

  it("have the split in the tooltip, also for one script", async () => {
    assert.match(String((await item("BML", "Util Libraries")).tooltip), /6 lines: 2 code, 3 comment, 1 blank\n1 comment block/);
    const one = String((await item("BML", "Util Libraries", "one")).tooltip);
    assert.match(one, /^Same as CPQ\n/);
    assert.match(one, /3 lines: 1 code, 1 comment, 1 blank\n0 comment blocks/);
  });

  it("change after a full refresh, not when only the rows are painted again", async () => {
    const before = (await item("BML", "Util Libraries")).description;
    write(util("one"), "x = 1;\ny = 2;\nz = 3;\na = 4;\n");
    tree.refresh({ keepCounts: true });
    assert.equal((await item("BML", "Util Libraries")).description, before);
    tree.refresh();
    assert.equal((await item("BML", "Util Libraries")).description, "2 scripts · 7 lines · 1 not deployed");
  });

  it("are not shown for an environment without scripts", async () => {
    rmSync(env, { recursive: true });
    assert.equal((await item()).description, "non-prod");
    assert.equal((await item("BML", "Util Libraries")).description, undefined);
  });
});

it("a script file is read again only when it changed", async () => {
  const path = write(util("one"), "x = 1;\n");
  const read: string[] = [];
  const sizes = new ScriptSizes(async (p) => {
    read.push(p);
    return "x = 1;\n";
  });
  await sizes.of(path);
  assert.equal((await sizes.of(path))?.total, 1);
  assert.equal(read.length, 1);
  write(util("one"), "x = 1;\ny = 22;\n");
  await sizes.of(path);
  assert.equal(read.length, 2);
  assert.equal(await sizes.of(join(env, "missing.bml")), null);
});

it("the download message names the number of BML scripts beside the number of files", async () => {
  const data = new TextEncoder().encode("return 1;");
  const files = [util("one"), util("one").replace(".bml", "-meta.json"), util("two"), script("beta", "hidden_c")];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(createZip(files.map((path) => ({ path, data }))) as never)) as typeof fetch;
  try {
    assert.equal(await downloadEnvironmentCode(service, output, preselected), true, seen.messages.join());
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(seen.messages.some((m) => m.startsWith("Downloaded 2 BML scripts (3 files) from Acme / DEV")), seen.messages.join("\n"));
});
