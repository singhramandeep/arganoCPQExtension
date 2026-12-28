// The rows of the CPQ Explorer on real files, with a stand-in for the VS Code API.

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rmSync } from "node:fs";
import { env, output, preselected, reset, script, seen, write } from "../helpers/vscode-stub.ts";
import { serializeSystemAttributes } from "../../src/shared/system-attributes.ts";
import { createZip } from "../../src/shared/zip.ts";
import { noSearches, noTasks } from "../helpers/no-tasks.ts";
import { applyDeps } from "../helpers/versions.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");
const { downloadEnvironmentCode } = await import("../../src/client/commands/download.ts");
const { copyRowName, revealScript } = await import("../../src/client/commands/explorer-names.ts");
const { scanAndSaveDataTableUsage } = await import("../../src/client/data-table-usage-store.ts");
const { ScriptSizes } = await import("../../src/client/script-sizes.ts");

const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const resources = fileURLToPath(new URL("../../resources", import.meta.url));
const util = (name: string): string => `developerTools/bmlLibrary/${name}/${name}.bml`;

let undeployed: string[] = [];
const statuses = {
  shownStatus: async (path: string) => ({ mark: "", color: "green" as const, words: "Same as CPQ", tooltip: "Same as CPQ", undeployed: undeployed.some((name) => path.endsWith(`${name}.bml`)) }),
};
let tree = new BmlTreeDataProvider(service, output, resources, statuses, noTasks, noSearches);
type Node = NonNullable<Parameters<typeof tree.getChildren>[0]>;

function open(...path: string[]): Node {
  let node: Node | undefined;
  for (const label of path) {
    node = tree.getChildren(node).find((n) => n.label === label || n.variableName === label);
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
  tree = new BmlTreeDataProvider(service, output, resources, statuses, noTasks, noSearches);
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

  it("are beside 'not checked' on a script that a rules file leaves out", async () => {
    write(".bmlrules.json", JSON.stringify({ leftOut: [util("one")] }));
    assert.equal((await item("BML", "Util Libraries", "one")).description, "Same as CPQ · not checked");
    assert.match(String((await item("BML", "Util Libraries", "one")).tooltip), /Not checked: a \.bmlrules\.json leaves it out/);
    assert.equal((await item("BML", "Util Libraries", "two")).description, "Same as CPQ");
    rmSync(join(env, ".bmlrules.json"));
    tree.forgetRules();
    assert.equal((await item("BML", "Util Libraries", "one")).description, "Same as CPQ");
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
    assert.equal(await downloadEnvironmentCode(service, output, applyDeps(service), preselected), true, seen.messages.join());
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(seen.messages.some((m) => m.startsWith("Downloaded 2 BML scripts (3 files) from Acme / DEV")), seen.messages.join("\n"));
});

it("a click on Commerce Attributes, a process or System opens the Attributes panel for that list", async () => {
  write("metadata/system-attributes.json", JSON.stringify({ systemAttributes: [{ variableName: "_flag", label: "", description: "", type: null }] }));
  const group = open("Acme", "DEV", "Commerce Attributes");
  for (const node of [group, ...tree.getChildren(group)]) {
    const item = await tree.getTreeItem(node);
    assert.equal(item.command?.command, "argano.bml.openAttributesPanel", String(item.label));
    assert.deepEqual(item.command?.arguments, [node]);
    assert.match(String(item.contextValue), /^(commerceAttributesGroup|bmlAttributeList)$/);
  }
});

describe("Metadata Files", () => {
  const files = async (): Promise<[string, unknown, string | undefined][]> => {
    const items = await Promise.all(tree.getChildren(open("Acme", "DEV", "Metadata Files")).map((n) => tree.getTreeItem(n)));
    return items.map((i) => [String(i.label), i.description, i.command?.command]);
  };

  it("lists the library directory, the system attributes and the common variables of each selected process", async () => {
    write("metadata/library-directory.md", "x");
    write("metadata/system-attributes.md", "x");
    for (const process of ["alpha", "beta", "gamma"]) write(`metadata/${process}/common-variables.md`, "x");
    assert.deepEqual(await files(), [
      ["library-directory.md", "", "vscode.openWith"],
      ["system-attributes.md", "", "argano.bml.openGeneratedFile"],
      ["common-variables.md", "alpha", "argano.bml.openGeneratedFile"],
      ["common-variables.md", "gamma", "argano.bml.openGeneratedFile"],
    ]);
    const [first] = tree.getChildren(open("Acme", "DEV", "Metadata Files"));
    assert.equal((await tree.getTreeItem(first)).command?.arguments?.[1], "default", "the text editor, not a preview");
  });

  it("a missing file names the setup step that creates it, and a click opens the settings of the environment", async () => {
    assert.deepEqual(await files(), [
      ["library-directory.md", "Not created yet. Step 1: Download Code", "argano.bml.manageEnvironments"],
      ["system-attributes.md", "Not created yet. Step 3: Fetch System Attributes", "argano.bml.manageEnvironments"],
      ["common-variables.md", "alpha · Not created yet. Step 8: Analyze Code", "argano.bml.manageEnvironments"],
      ["common-variables.md", "gamma · Not created yet. Step 8: Analyze Code", "argano.bml.manageEnvironments"],
    ]);
    const [first] = tree.getChildren(open("Acme", "DEV", "Metadata Files"));
    assert.deepEqual((await tree.getTreeItem(first)).command?.arguments, [{ customerName: "Acme", environmentName: "DEV" }]);
  });
});

describe("Developer Documents", () => {
  it("lists the documents of the selected processes and of Util libraries, and is there only with a document", async () => {
    assert.ok(!labels().includes("Developer Documents"));
    write("bml-developer-docs/beta/hidden.md", "x");
    assert.ok(!labels().includes("Developer Documents"), "beta is not selected");
    write("bml-developer-docs/tax.md", "x");
    write("bml-developer-docs/alpha/Check (Validation Rule).md", "x");
    write("bml-developer-docs/notes.txt", "x");
    const rows = await Promise.all(tree.getChildren(open("Acme", "DEV", "Developer Documents")).map((n) => tree.getTreeItem(n)));
    assert.deepEqual(rows.map((r) => [String(r.label), r.description, r.contextValue, r.command?.command]), [
      ["Check (Validation Rule)", "alpha", "bmlDocument", "argano.bml.openDeveloperDocument"],
      ["tax", "Util", "bmlDocument", "argano.bml.openDeveloperDocument"],
    ]);
  });
});

describe("copy and reveal", () => {
  const copied = async (...path: string[]): Promise<[string, string | undefined]> => {
    const node = open("Acme", "DEV", ...path);
    await copyRowName(node);
    return [seen.clipboard, (await tree.getTreeItem(node)).contextValue];
  };

  it("a script copies its bare name and can be shown in the file manager", async () => {
    const path = write(script("alpha", "tax_c"), "x = 1;\n");
    assert.deepEqual(await copied("BML", "Commerce", "alpha", "tax_c"), ["tax_c", "bmlScript"]);
    await revealScript(open("Acme", "DEV", "BML", "Commerce", "alpha", "tax_c"));
    assert.deepEqual(seen.commands.map(([command, uri]) => [command, (uri as { fsPath: string }).fsPath]), [["revealFileInOS", path]]);
  });

  it("an attribute copies its BML name: only a header attribute that starts with _ gets the main document prefix", async () => {
    const attribute = (variableName: string) => ({ variableName, label: "", description: "", userDefault: null, type: "String", usageType: "Standard", dateModified: null });
    write("metadata/system-attributes.json", serializeSystemAttributes([{ variableName: "_system_date", label: "", type: "Date" }] as never));
    write("metadata/alpha/attributes.json", JSON.stringify({ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attribute("_shipTo_t_city"), attribute("total_t")], transactionLine: [attribute("_price_each")] }));
    const group = ["Commerce Attributes", "alpha"];
    assert.deepEqual(await copied(...group, "Transaction", "Standard", "String", "_transaction_shipTo_t_city"), ["_transaction_shipTo_t_city", "bmlAttribute"]);
    assert.equal((await copied(...group, "Transaction", "Standard", "String", "total_t"))[0], "total_t");
    assert.equal((await copied(...group, "Transaction Line", "Standard", "String", "_price_each"))[0], "_price_each");
    const [type] = tree.getChildren(open("Acme", "DEV", "Commerce Attributes", "System"));
    await copyRowName(tree.getChildren(type)[0]);
    assert.equal(seen.clipboard, "_system_date");
  });

  it("a data table, an index and a missing index copy their name as CPQ spells it", async () => {
    const column = (name: string, index: boolean) => ({ name, type: "String", description: "", key: false, index, order: null });
    write("metadata/dataTables.json", JSON.stringify({ tables: [{ name: "Part_Rates", description: "", isLive: true, folder: "pricing", columns: [column("PartNo", true), column("Region", false)] }] }));
    write(script("alpha", "rate_c"), 'r = bmql("select PartNo from part_rates where region = \'EU\'");\n');
    await scanAndSaveDataTableUsage(env, output, false, service.selectedProcesses(join(env, "metadata", "dataTables.json")));
    const path = ["Data Tables", "pricing", "Part_Rates"];
    assert.deepEqual(await copied(...path), ["Part_Rates", "bmlDataTable"]);
    assert.deepEqual(await copied(...path, "PartNo"), ["PartNo", "bmlDataTableIndex"]);
    assert.deepEqual(await copied(...path, "Region"), ["Region", "bmlDataTableIndex"]);
  });

  it("a row without a name to copy leaves the clipboard alone", async () => {
    seen.clipboard = "mine";
    await copyRowName(open("Acme", "DEV", "BML"));
    await copyRowName(undefined);
    assert.equal(seen.clipboard, "mine");
  });
});
