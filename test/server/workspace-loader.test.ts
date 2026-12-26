import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkspaceLoader } from "../../src/server/workspace-loader.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

function write(root: string, relative: string, text: string): string {
  const full = join(root, relative);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, text);
  return full;
}

function withWorkspace(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "bml-loader-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("scan loads scripts, meta files and environment markers, skipping node_modules", () => {
  withWorkspace((root) => {
    write(root, "acme/dev/.bmlenv.json", "{}");
    write(root, "acme/dev/developerTools/bmlLibrary/a/a.bml", "return 1;");
    write(root, "acme/dev/developerTools/bmlLibrary/a/a-meta.json", JSON.stringify({ variableName: "a", returnType: "String", parameters: [] }));
    write(root, "node_modules/x/developerTools/bmlLibrary/b/b.bml", "return 2;");
    const index = new WorkspaceIndex();
    const loader = new WorkspaceLoader(index);
    loader.scan([root]);
    assert.equal(index.entries().length, 1);
    assert.equal(index.entries()[0].meta?.variableName, "a");
    assert.deepEqual(index.roots(), [join(root, "acme", "dev").replace(/\\/g, "/").replace(/^([A-Z]):/, (_m, d: string) => `${d.toLowerCase()}:`)]);
  });
});

test("a changed file is reloaded and a deleted file is removed", () => {
  withWorkspace((root) => {
    const code = write(root, "env/developerTools/bmlLibrary/a/a.bml", "return 1;");
    const index = new WorkspaceIndex();
    const loader = new WorkspaceLoader(index);
    loader.scan([root]);
    writeFileSync(code, "return 2;");
    loader.reload(code);
    assert.equal(index.text(code), "return 2;");
    rmSync(code);
    loader.reload(code);
    assert.equal(index.entries().length, 0);
  });
});

test("marker files added later redefine the environment roots", () => {
  withWorkspace((root) => {
    const code = write(root, "customer/dev/developerTools/bmlLibrary/a/a.bml", "return 1;");
    const index = new WorkspaceIndex();
    const loader = new WorkspaceLoader(index);
    loader.scan([root]);
    const before = index.rootOf(code);
    const marker = write(root, "customer/dev/.bmlenv.json", "{}");
    loader.reload(marker);
    assert.equal(index.rootOf(code), before, "layout already implies the same root here");
    const nested = write(root, "customer/dev/sub/.bmlenv.json", "{}");
    write(root, "customer/dev/sub/developerTools/bmlLibrary/c/c.bml", "return 3;");
    loader.reload(nested);
    loader.scan([root]);
    assert.ok(index.roots().length >= 2);
  });
});

test("an invalid .bmlrules.json is reported and its rules are ignored", () => {
  withWorkspace((root) => {
    const rules = write(root, "env/.bmlrules.json", "{ not json");
    const errors: string[] = [];
    const loader = new WorkspaceLoader(new WorkspaceIndex(), (path, error) => errors.push(`${path}: ${String(error)}`));
    loader.scan([root]);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].startsWith(rules));
    assert.match(errors[0], /not a valid \.bmlrules\.json/);
  });
});

test("a folder opened inside an environment uses the selection of the marker above it", () => {
  withWorkspace((root) => {
    write(root, "copy/.bmlenv.json", JSON.stringify({ customer: "Acme", environment: "DEV" }));
    const script = (process: string): string => write(root, `copy/commerceAndDocuments/processDefinition/${process}/transaction/libraries/x_c/x_c.bml`, "return 1;");
    const [alpha, beta] = [script("alpha"), script("beta")];
    const index = new WorkspaceIndex();
    const loader = new WorkspaceLoader(index);
    loader.scan([join(root, "copy", "commerceAndDocuments")]);
    const commerceProcesses = [{ processVarName: "alpha", transactionVarName: "transaction", transactionLineVarName: "transactionLine" }];
    loader.setCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", commerceProcesses }] }]);
    assert.deepEqual([index.isUnselected(alpha), index.isUnselected(beta)], [false, true]);
  });
});

test("All Code is loaded for the usage counts, but never as a library", () => {
  withWorkspace((root) => {
    const copy = write(root, "acme/dev/all-code/Kind/bmlLibrary/a/a.bml", "return 1;");
    write(root, "acme/dev/all-code/all-code-index.json", '{"processes":{"Quotes":"quotes"}}');
    const index = new WorkspaceIndex();
    const loader = new WorkspaceLoader(index);
    loader.scan([root]);
    assert.equal(index.entries().length, 0);
    loader.reload(copy);
    assert.equal(index.entries().length, 0);
    assert.equal(index.text(copy), "return 1;");
    assert.equal(index.processOf(join(root, "acme/dev/all-code/Commerce Process/Quotes/Rule/A.bml")), "quotes");
  });
});
