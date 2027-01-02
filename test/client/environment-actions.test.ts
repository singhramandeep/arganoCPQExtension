// Manage Environments buttons must run the registered commands, so they share the command's
// side effects (clean baseline after download, Explorer refresh after fetching data tables).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENVIRONMENT_ACTION_COMMANDS } from "../../src/client/environment-actions.ts";

const read = (relative: string): string => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const manifest = JSON.parse(read("package.json"));

test("every Manage Environments action maps to a contributed command", () => {
  const contributed = new Set(manifest.contributes.commands.map((c: { command: string }) => c.command));
  assert.deepEqual(Object.keys(ENVIRONMENT_ACTION_COMMANDS).sort(), ["analyzeCode", "downloadEnvironment", "fetchAttributeDetails", "fetchAttributes", "fetchConfigAttributes", "fetchDataTables", "fetchSystemAttributes", "getAllCode", "getUsersAndGroups"]);
  for (const command of Object.values(ENVIRONMENT_ACTION_COMMANDS)) assert.ok(contributed.has(command), `${command} is not contributed`);
});

test("the environments panel runs actions through commands instead of calling the command functions", () => {
  const panel = read("src/client/commands/environments.ts");
  for (const fn of ["downloadEnvironmentCode", "fetchCommerceAttributesCommand", "fetchDataTablesCommand", "analyzeCodeCommand"]) {
    assert.ok(!panel.includes(fn), `environments.ts calls ${fn} directly and bypasses the registered command`);
  }
  assert.match(panel, /executeCommand(?:<boolean>)?\(ENVIRONMENT_ACTION_COMMANDS\[/);
});

test("the registered commands accept a preselected environment and resolve it against configured environments", () => {
  const extension = read("src/client/extension.ts");
  assert.match(extension, /"argano\.bml\.fetchCommerceAttributes",\s*asStep\("\w+", async \(preselected(?:, options)?\) =>/);
  assert.match(extension, /"argano\.bml\.fetchAttributeDetails",\s*asStep\("\w+", async \(preselected(?:, options)?\) =>/);
  assert.match(extension, /"argano\.bml\.fetchDataTables",\s*asStep\("\w+", async \(preselected(?:, options)?\) =>/);
  assert.match(extension, /"argano\.bml\.analyzeCode",\s*asStep\("\w+", async \(preselected(?:, options)?\) =>/);
  // The commands must return their boolean, so Manage Environments can record last-run only on success.
  for (const [name, command] of [
    ["downloadEnvironment", "downloadEnvironmentCode"],
    ["fetchSystemAttributes", "fetchSystemAttributesCommand"],
    ["fetchCommerceAttributes", "fetchCommerceAttributesCommand"],
    ["fetchAttributeDetails", "fetchCommerceAttributeDetailsCommand"],
    ["fetchDataTables", "fetchDataTablesCommand"],
    ["getUsersAndGroups", "getUsersAndGroupsCommand"],
  ]) {
    assert.match(extension, new RegExp(`"argano\\.bml\\.${name}", asStep\\("\\w+", async \\(preselected, options\\) => ${command}\\(`), `${name} must return the command boolean`);
  }
  assert.match(extension, /"argano\.bml\.analyzeCode"[\s\S]*?const ok = await[\s\S]*?return ok;/);

  for (const file of [
    "src/client/commands/download.ts",
    "src/client/commands/fetch-data-tables.ts",
    "src/client/commands/fetch-attributes.ts",
    "src/client/commands/fetch-system-attributes.ts",
    "src/client/commands/analyze-code.ts",
  ]) {
    const src = read(file);
    assert.ok(src.includes("await chooseEnvironment("), `${file} must resolve preselected via chooseEnvironment`);
    assert.ok(!src.includes("preselected ?? (await pickEnvironment"), `${file} must not trust preselected directly`);
  }
  assert.match(read("src/client/choose-environment.ts"), /function chooseEnvironment[\s\S]*await resolveSelectedEnvironment\(service, output, preselected\)/);
});
