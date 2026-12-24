// The #bmlMetadata tool: agents searched `**/metadata/common-variables.md`, missed `metadata/<process>/`, and told
// the user to run Analyze Code although the file existed. Made-up customer and process names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseProcess, metadataReport, processOfScript } from "../../src/shared/metadata-locator.ts";
import { composeAiRules } from "../../src/shared/ai-knowledge.ts";

const env = "c:\\ws\\Acme\\DEV";
const paths = [
  `${env}\\metadata\\library-directory.md`,
  `${env}\\metadata\\dataTables.json`,
  `${env}\\metadata\\system-attributes.json`,
  `${env}\\metadata\\system-attributes.md`,
  `${env}\\metadata\\widgetproc\\common-variables.md`,
  `${env}\\metadata\\widgetproc\\attributes.json`,
  "c:\\ws\\Other\\PROD\\metadata\\library-directory.md",
];
const script = "C:\\ws\\Acme\\DEV\\commerceAndDocuments\\processDefinition\\widgetproc\\transaction\\libraries\\setX\\setX.bml";

test("finds common-variables.md inside the process folder", () => {
  const report = JSON.parse(metadataReport(paths));
  const acme = report.environments.find((e: { environment: string }) => e.environment === "c:/ws/Acme/DEV");
  assert.equal(acme.processes.widgetproc.commonVariables, "c:/ws/Acme/DEV/metadata/widgetproc/common-variables.md");
  assert.equal(acme.processes.widgetproc.attributes, "c:/ws/Acme/DEV/metadata/widgetproc/attributes.json");
  assert.equal(acme.libraryDirectory, "c:/ws/Acme/DEV/metadata/library-directory.md");
  assert.equal(acme.dataTables, "c:/ws/Acme/DEV/metadata/dataTables.json");
  assert.equal(acme.systemAttributes, "c:/ws/Acme/DEV/metadata/system-attributes.md");
});

test("with a script path, returns only its environment and names its process (drive letter case ignored)", () => {
  const report = JSON.parse(metadataReport(paths, script));
  assert.equal(report.environments.length, 1);
  assert.equal(report.process, "widgetproc");
  assert.deepEqual(report.notes, []);
  assert.equal(processOfScript(script), "widgetproc");
});

test("says what to run only when the files really are missing", () => {
  assert.match(JSON.parse(metadataReport([])).notes[0], /Download Environment Code, then BML: Analyze Code/);
  const noCommon = JSON.parse(metadataReport([`${env}\\metadata\\widgetproc\\attributes.json`]));
  assert.match(noCommon.notes[0], /no common-variables\.md for process widgetproc/);
  assert.match(noCommon.notes[1], /no system-attributes\.json.*Step 2/);
});

test("the instructions give a search pattern that includes the process folder", () => {
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  assert.match(rules, /\*\*\/metadata\/\*\/common-variables\.md/);
  assert.match(rules, /#bmlMetadata/);
  assert.match(rules, /Never tell the user a metadata file is missing after one failed search/);
});

test("Cursor and Antigravity rules keep the search patterns but drop the VS Code tool sentence", () => {
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  const composed = composeAiRules(rules, "", false, 3);
  assert.doesNotMatch(composed, /#bmlMetadata|#bmlSettings/);
  assert.match(composed, /\*\*\/metadata\/\*\/common-variables\.md/);
});

test("a folder above the environment (workspace root, customer folder) finds it, as agents pass those", () => {
  for (const folder of ["c:\\ws", "C:\\ws\\Acme", "c:\\ws\\Acme\\", "c:\\ws\\Acme\\DEV"]) {
    const report = JSON.parse(metadataReport(paths, folder));
    assert.ok(report.environments.some((e: { environment: string }) => e.environment === "c:/ws/Acme/DEV"), folder);
    assert.deepEqual(report.notes, [], folder);
  }
  assert.equal(JSON.parse(metadataReport(paths, "C:\\ws\\Acme")).environments.length, 1, "only the customer's own environments");
});

test("a path outside every environment lists all environments instead of saying metadata is missing", () => {
  const report = JSON.parse(metadataReport(paths, "d:\\elsewhere"));
  assert.equal(report.environments.length, 2);
  assert.match(report.notes[0], /not inside any downloaded environment/);
  assert.doesNotMatch(report.notes.join(" "), /Analyze Code/);
});

test("a script's report holds only its own process, and several processes come with a warning not to combine them", () => {
  const two = [...paths, `${env}\\metadata\\otherproc\\common-variables.md`];
  assert.deepEqual(Object.keys(JSON.parse(metadataReport(two, script)).environments[0].processes), ["widgetproc"]);
  assert.match(JSON.parse(metadataReport(two, env)).notes.join(" "), /several commerce processes \(widgetproc, otherproc\).*never combine/);
});

test("a lookup reads one process: the script's own, the one asked for, or the only one", () => {
  const both = ["widgetproc", "otherproc"];
  assert.deepEqual(chooseProcess(both, script, undefined), { process: "widgetproc" });
  assert.deepEqual(chooseProcess(both, undefined, "OtherProc"), { process: "otherproc" });
  assert.deepEqual(chooseProcess(["widgetproc"], undefined, undefined), { process: "widgetproc" });
  for (const result of [chooseProcess(both, undefined, undefined), chooseProcess(both, script, "otherproc"), chooseProcess(both, undefined, "nope")]) assert.ok("message" in result);
});
