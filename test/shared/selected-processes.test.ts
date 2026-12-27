// Only the selected commerce processes of an environment are used (ADR 0011). Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../../src/shared/catalog.ts";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import type { Customer } from "../../src/shared/environments.ts";
import { readDiagnosticOptions } from "../../src/shared/options.ts";
import { isInUnselectedProcess, processOfPath, selectedProcessesOf, environmentsByRoot, selectionsByRoot, splitDownload } from "../../src/shared/selected-processes.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const row = (processVarName: string) => ({ processVarName, transactionVarName: "transaction", transactionLineVarName: "transactionLine" });
const code = (process: string, name: string): string => `/ws/Acme/DEV/commerceAndDocuments/processDefinition/${process}/transaction/libraries/${name}/${name}.bml`;
const customers = (...processes: string[]): Customer[] => [
  { name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", ...(processes.length === 0 ? {} : { commerceProcesses: processes.map(row) }) }] },
];

test("a path belongs to a process only inside its code or metadata folder", () => {
  assert.equal(processOfPath("C:\\ws\\Acme\\DEV\\commerceAndDocuments\\processDefinition\\alpha\\x.bml"), "alpha");
  assert.equal(processOfPath("/ws/Acme/DEV/metadata/alpha/attributes.json"), "alpha");
  assert.equal(processOfPath("/ws/Acme/DEV/bml-developer-docs/alpha/a_c.md"), "alpha");
  for (const path of ["/ws/Acme/DEV/metadata/dataTables.json", "/ws/Acme/DEV/bml-developer-docs/helper.md", "/ws/Acme/DEV/developerTools/bmlLibrary/a/a.bml", "/ws/metadata/DEV/.bmlenv.json", "/ws/loose.bml"]) {
    assert.equal(processOfPath(path), undefined, path);
  }
});

test("without a saved selection every process is used; with one, the others are not, whatever the letter case", () => {
  assert.equal(isInUnselectedProcess(code("beta", "b_c"), selectedProcessesOf(customers()[0].environments[0])), false);
  const selected = selectedProcessesOf({ commerceProcesses: [row("Alpha")] });
  assert.equal(isInUnselectedProcess(code("alpha", "a_c"), selected), false);
  assert.equal(isInUnselectedProcess(code("beta", "b_c"), selected), true);
  assert.equal(isInUnselectedProcess("/ws/Acme/DEV/developerTools/bmlLibrary/a/a.bml", selected), false);
});

test("a download is split into files to write, processes left out and selected processes without files", () => {
  const entries = ["developerTools/bmlLibrary/u/u.bml", "commerceAndDocuments/processDefinition/alpha/a.bml", "commerceAndDocuments/processDefinition/beta/b.bml", "commerceAndDocuments/other.json"].map((path) => ({ path }));
  const split = splitDownload(entries, { commerceProcesses: [row("alpha"), row("gamma")] });
  assert.deepEqual(split.kept.map((e) => e.path), [entries[0].path, entries[1].path, entries[3].path]);
  assert.deepEqual([split.skipped, split.missing], [["beta"], ["gamma"]]);
  assert.equal(splitDownload(entries, {}).kept.length, 4);
});

const attributes = (process: string, name: string): string =>
  JSON.stringify({ processVarName: process, transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [{ variableName: name, label: "", description: "", type: "Text", usageType: null }], transactionLine: [] });

function indexWith(...selected: string[]): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.upsertFile(code("alpha", "a_c"), "return unknownName;");
  index.upsertFile(code("beta", "b_c"), "return unknownName;");
  index.upsertFile("/ws/Acme/DEV/developerTools/bmlLibrary/u/u.bml", 'return "";');
  index.upsertFile("/ws/Acme/DEV/metadata/alpha/attributes.json", attributes("alpha", "alphaOnly_t"));
  index.upsertFile("/ws/Acme/DEV/metadata/beta/attributes.json", attributes("beta", "betaOnly_t"));
  index.setSelections(selectionsByRoot(index.roots(), new Map(), ["/ws"], customers(...selected)));
  return index;
}

test("the index names a process with its label in the settings when All Code has no name", () => {
  const index = indexWith("alpha");
  const [customer] = customers("alpha", "beta");
  const [environment] = customer.environments;
  const commerceProcesses = (environment.commerceProcesses ?? []).map((p) => ({ ...p, label: p.processVarName === "alpha" ? "Quote Flow" : "Default" }));
  index.setEnvironments(environmentsByRoot(index.roots(), new Map(), ["/ws"], [{ ...customer, environments: [{ ...environment, commerceProcesses }] }]));
  assert.equal(index.processTitle(code("alpha", "a_c"), "alpha"), "Quote Flow (alpha)");
  assert.equal(index.processTitle(code("alpha", "a_c"), "beta"), "beta");
});

test("the index returns no code or attributes of an unselected process", () => {
  const index = indexWith("alpha");
  assert.deepEqual(index.entries().map((e) => e.location.varName).sort(), ["a_c", "u"]);
  assert.deepEqual(index.allAttributeFiles().map((f) => f.file.processVarName), ["alpha"]);
  assert.equal(index.documentPaths("/ws/Acme/DEV").length, 2);
  assert.equal(index.commerceAttributes(code("beta", "b_c")).length, 0);
  assert.equal(indexWith().entries().length, 3, "never saved: all of them");
});

test("a script outside every process never gets the attributes of several processes mixed", () => {
  const util = "/ws/Acme/DEV/developerTools/bmlLibrary/u/u.bml";
  assert.deepEqual(indexWith("alpha", "beta").commerceAttributes(util), []);
  assert.deepEqual(indexWith("alpha").commerceAttributes(util).map((e) => e.attribute.variableName), ["alphaOnly_t"]);
});

test("a script of an unselected process shows one warning and no other check", () => {
  const input = { index: indexWith("alpha"), catalog: createCatalog({ functions: [] } as never, {}), options: readDiagnosticOptions({}) };
  assert.deepEqual(diagnose({ ...input, path: code("beta", "b_c") }).map((d) => d.code), ["process-not-selected"]);
  assert.ok(diagnose({ ...input, path: code("alpha", "a_c") }).every((d) => d.code !== "process-not-selected"));
});

test("a marker file names the environment of a folder with any name; with a broken or unknown marker the folder names decide, as in the client", () => {
  const known = customers("alpha");
  assert.deepEqual([...selectionsByRoot([], new Map([["/ws/Copy", { customer: "Acme", environment: "DEV" }]]), ["/ws"], known).keys()], ["/ws/copy"]);
  assert.equal(selectionsByRoot([], new Map([["/ws/Acme/DEV", null]]), ["/ws"], known).size, 1);
  assert.equal(selectionsByRoot([], new Map([["/ws/Acme/DEV", { customer: "ACME", environment: "DEV" }]]), ["/ws"], known).size, 1);
  assert.equal(selectionsByRoot([], new Map([["/ws/Copy", null]]), ["/ws"], known).size, 0);
});
