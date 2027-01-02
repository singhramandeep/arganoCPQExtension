// The Claude Code hook that stops the AI reading existing customer BML. Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedScripts, decide, globAvoidsCode, globReachesReviewStore, isCustomerCode, isReviewStore, scriptName } from "../../src/shared/claude-hook-policy.ts";

const ENV = "C:\\work\\acme\\Widgets\\DEV";
const LIB = `${ENV}\\commerceAndDocuments\\processDefinition\\quote\\transaction\\libraries\\priceCheck_c\\priceCheck_c.bml`;
const UTIL = `${ENV}\\developerTools\\bmlLibrary\\fetchToken\\fetchToken.bml`;
const line = (role: string, content: unknown) => JSON.stringify({ message: { role, content } });
const transcript = [
  line("user", "<ide_opened_file>The user opened the file " + LIB + "</ide_opened_file> fix the warnings"),
  line("assistant", [{ type: "tool_use", name: "Write", input: { file_path: `${ENV}\\commerceAndDocuments\\processDefinition\\quote\\transaction\\libraries\\newHold_c\\newHold_c.bml` } }]),
  line("assistant", [{ type: "tool_use", name: "Agent", input: { prompt: "Change orderSync_c so it skips cancelled lines" } }]),
];
const holds = (dir: string) => dir.toLowerCase().startsWith("c:\\work\\acme");
const run = (tool_name: string, tool_input: Record<string, unknown>) => decide({ tool_name, tool_input, cwd: "C:\\work\\acme" }, () => transcript, holds, () => []);

test("scriptName and isCustomerCode", () => {
  assert.equal(scriptName(LIB), "pricecheck_c");
  assert.equal(scriptName(LIB.replace(".bml", "-meta.json")), "pricecheck_c");
  assert.ok(isCustomerCode(UTIL));
  assert.ok(isCustomerCode(LIB.replace(".bml", "-meta.json")));
  assert.equal(isCustomerCode("C:\\elsewhere\\scratch.bml"), false);
  assert.equal(isCustomerCode(`${ENV}\\metadata\\library-directory.md`), false);
});

test("allowedScripts collects user words, files the AI wrote and subagent prompts", () => {
  const allowed = allowedScripts(transcript);
  for (const name of ["pricecheck_c", "newhold_c", "ordersync_c"]) assert.ok(allowed.has(name), name);
  assert.equal(allowed.has("fetchtoken"), false);
});

test("Read: allowed for the named script and its meta, denied for other customer code", () => {
  assert.equal(run("Read", { file_path: LIB }), null);
  assert.equal(run("Read", { file_path: LIB.replace(".bml", "-meta.json") }), null);
  assert.match(String(run("Read", { file_path: UTIL })), /Blocked by the Oracle CPQ BML Workbench extension/);
  assert.equal(run("Read", { file_path: `${ENV}\\metadata\\quote\\common-variables.md` }), null);
  assert.equal(run("Read", { file_path: "C:\\Users\\me\\.vscode\\extensions\\argano\\resources\\topics\\13-integrations-http.md" }), null);
  assert.equal(run("Read", { file_path: "C:\\elsewhere\\scratch.bml" }), null);
});

test("Grep: folder searches over customer code are denied unless kept to other files", () => {
  assert.match(String(run("Grep", { pattern: "urldatabypost" })), /Blocked/);
  assert.match(String(run("Grep", { pattern: "x", glob: "*.bml", path: ENV })), /Blocked/);
  assert.match(String(run("Grep", { pattern: "x", glob: "**/*.json", path: ENV })), /Blocked/);
  assert.equal(run("Grep", { pattern: "x", glob: "*.md", path: ENV }), null);
  assert.equal(run("Grep", { pattern: "holdCode", glob: "*.md", path: `${ENV}\\metadata` }), null);
  assert.equal(run("Grep", { pattern: "holdCode", glob: "**/attributes.json", path: `${ENV}\\metadata` }), null);
  assert.equal(run("Grep", { pattern: "x", path: `${ENV}\\metadata\\quote\\attributes.json` }), null);
  assert.equal(run("Grep", { pattern: "x", path: `${ENV}\\metadata\\quote` }), null, "a process folder does not hold the saved reviews");
  assert.equal(run("Grep", { pattern: "x", path: LIB }), null);
  assert.match(String(run("Grep", { pattern: "x", path: UTIL })), /Blocked/);
  assert.equal(decide({ tool_name: "Grep", tool_input: { pattern: "x" }, cwd: "D:\\other-project" }, () => [], holds, () => []), null, "projects without CPQ code are untouched");
});

test("globAvoidsCode", () => {
  assert.ok(globAvoidsCode("*.md", ENV));
  assert.ok(globAvoidsCode("**/*.{md,txt}", ENV));
  assert.equal(globAvoidsCode("*.json", ENV), false);
  assert.equal(globAvoidsCode("*.json", `${ENV}\\metadata`), false, "a *.json search in metadata would reach script-reviews.json");
  assert.ok(globAvoidsCode("attributes.json", `${ENV}\\metadata`));
  assert.ok(globAvoidsCode("**/{attributes,dataTables}.json", `${ENV}\\metadata`));
  assert.equal(globAvoidsCode("*", ENV), false);
  assert.equal(globAvoidsCode("", ENV), false);
});

test("Bash: reading customer scripts by shell is denied, named ones allowed", () => {
  assert.match(String(run("Bash", { command: `cat "${UTIL}"` })), /Blocked/);
  assert.match(String(run("Bash", { command: "grep -r urldata --include=*.bml ." })), /Blocked/);
  assert.equal(run("Bash", { command: `head -20 ${LIB}` }), null);
  assert.equal(run("Bash", { command: "npm test" }), null);
  assert.equal(run("Edit", { file_path: UTIL }), null, "other tools are not checked");
  assert.equal(run("Bash", { command: "sed -i 's/x/y/' src/a.ts && echo 'the companion -meta.json file' >> notes.md" }), null, "text that mentions -meta.json is not a read");
  assert.equal(run("Bash", { command: "grep -n 03-meta-json.md resources/topics/index.txt" }), null);
  assert.equal(decide({ tool_name: "Bash", tool_input: { command: "grep -r x --include=*.bml ." }, cwd: "D:\\other" }, () => [], holds, () => []), null, "no CPQ code in the folder");
  assert.match(String(run("Bash", { command: "cat fetchToken.bml" })), /Blocked/, "a bare script name inside a CPQ workspace");
});

const STORE = `${ENV}\\metadata\\script-reviews.json`;

test("isReviewStore and globReachesReviewStore recognise the saved reviews file", () => {
  assert.ok(isReviewStore(STORE));
  assert.ok(isReviewStore("/ws/acme/dev/metadata/Script-Reviews.json"));
  assert.equal(isReviewStore(`${ENV}\\metadata\\quote\\attributes.json`), false);
  for (const glob of ["", "*.json", "**/*.json", "script-reviews.json", "**/script-reviews.*", "*.{md,json}", "*"]) assert.ok(globReachesReviewStore(glob), glob);
  for (const glob of ["*.md", "attributes.json", "**/dataTables.json", "*.{md,txt}", "**/{attributes,dataTables}.json"]) assert.equal(globReachesReviewStore(glob), false, glob);
});

test("the saved reviews file holds customer code, so no tool may read it, even if the user names it", () => {
  assert.match(String(run("Read", { file_path: STORE })), /saved reviews/i);
  assert.match(String(run("Grep", { pattern: "x", path: STORE })), /saved reviews/i);
  assert.match(String(run("Grep", { pattern: "x", path: `${ENV}\\metadata` })), /saved reviews/i, "a folder search with no glob reaches it");
  assert.match(String(run("Grep", { pattern: "x", glob: "*.json", path: `${ENV}\\metadata` })), /saved reviews/i);
  assert.match(String(run("Bash", { command: `cat "${STORE}"` })), /saved reviews/i);
  assert.match(String(run("Bash", { command: "type metadata\\script-reviews.json" })), /saved reviews/i);
  assert.match(String(run("Bash", { command: "cat metadata/*" })), /saved reviews/i);
  assert.equal(run("Bash", { command: "cat metadata/quote/common-variables.md" }), null);
  assert.equal(run("Bash", { command: "npm test" }), null);
});

test("the Task cache can hold customer data, so no tool may read it", () => {
  const stored = "C:\\Users\\me\\AppData\\Roaming\\Code\\User\\globalStorage\\argano.bml\\cpq-task-cache";
  assert.match(String(run("Read", { file_path: `${stored}\\0a-1b\\list.json` })), /CPQ tasks/);
  assert.match(String(run("Grep", { pattern: "x", path: stored })), /CPQ tasks/);
  assert.match(String(run("Bash", { command: "cat ~/x/cpq-task-cache/0a-1b/list.json" })), /CPQ tasks/);
  assert.equal(run("Bash", { command: 'grep -rn "cpq-task-cache" src' }), null, "a search for the word is no read");
});

test("the stored earlier versions hold customer code, so no tool may read them", () => {
  const stored = "C:\\Users\\me\\AppData\\Roaming\\Code\\User\\workspaceStorage\\1a\\argano.bml\\bml-versions";
  assert.match(String(run("Read", { file_path: `${stored}\\fetched\\0a1b.json` })), /earlier versions/);
  assert.match(String(run("Grep", { pattern: "x", path: stored })), /earlier versions/);
  assert.match(String(run("Grep", { pattern: "x", glob: "**/bml-versions/**", path: "C:\\Users\\me" })), /earlier versions/);
  assert.match(String(run("Bash", { command: "cat ~/x/bml-versions/backups/0a1b-1-0.json" })), /earlier versions/);
  assert.match(String(run("Bash", { command: "cd ~/x/bml-versions && cat fetched/*" })), /earlier versions/);
  assert.match(String(run("Bash", { command: "cd bml-versions; cat fetched.json" })), /earlier versions/);
  assert.equal(run("Bash", { command: 'grep -rn "bml-versions" src' }), null, "a search for the word is no read");
  assert.equal(run("Read", { file_path: "C:\\repo\\src\\my-bml-versions-list.ts" }), null);
});

import { hookWrapper, upsertClaudeHook } from "../../src/shared/claude-setup.ts";

test("upsertClaudeHook adds once, keeps other hooks and settings, removes cleanly, refuses damaged files", () => {
  const cmd = '"C:\\Users\\me\\.argano-bml\\claude-hook.cmd"';
  const before = JSON.stringify({ model: "x", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "other" }] }], Stop: [] } });
  const added = upsertClaudeHook(before, cmd);
  assert.ok(added !== null);
  const parsed = JSON.parse(added);
  assert.equal(parsed.model, "x");
  assert.deepEqual(parsed.hooks.Stop, []);
  assert.equal(parsed.hooks.PreToolUse.length, 2);
  assert.equal(parsed.hooks.PreToolUse[1].matcher, "Read|Grep|Glob|Bash|PowerShell");
  assert.equal(upsertClaudeHook(added, cmd), null, "idempotent");
  const moved = JSON.parse(upsertClaudeHook(added, '"D:\\x\\.argano-bml\\claude-hook.cmd"') ?? "");
  assert.equal(moved.hooks.PreToolUse.length, 2, "a new path replaces the old entry");
  const removed = JSON.parse(upsertClaudeHook(added, null) ?? "");
  assert.deepEqual(removed.hooks.PreToolUse, [{ matcher: "Bash", hooks: [{ type: "command", command: "other" }] }]);
  assert.equal(upsertClaudeHook(before, null), null);
  assert.ok(upsertClaudeHook(null, cmd));
  assert.throws(() => upsertClaudeHook("{ nope", cmd));
});

test("hookWrapper runs the hook with VS Code's runtime in Node mode", () => {
  assert.match(hookWrapper(true, "C:\\VS Code\\Code.exe", "C:\\ext\\dist\\claude-hook.cjs").content, /set ELECTRON_RUN_AS_NODE=1\r\n"C:\\VS Code\\Code\.exe" "C:\\ext\\dist\\claude-hook\.cjs"/);
  assert.match(hookWrapper(false, "/usr/share/code/code", "/ext/dist/claude-hook.cjs").content, /^#!\/bin\/sh\nELECTRON_RUN_AS_NODE=1 exec /);
});

test("developer documents hold a script's whole code, so they follow the rule of the script", () => {
  const doc = (name: string): string => `${ENV}\\bml-developer-docs\\quote\\${name}.md`;
  const documents = (dir: string): string[] => {
    const prefix = dir === ENV ? "" : "Widgets/DEV/";
    return holds(dir) ? ["priceCheck_c", "fetchToken"].map((name) => `${prefix}bml-developer-docs/quote/${name}.md`) : [];
  };
  const withDocs = (tool_name: string, tool_input: Record<string, unknown>) => decide({ tool_name, tool_input, cwd: "C:\\work\\acme" }, () => transcript, holds, documents);
  assert.equal(withDocs("Read", { file_path: doc("priceCheck_c") }), null, "the user opened this script");
  assert.match(String(withDocs("Read", { file_path: doc("fetchToken") })), /Blocked/);
  assert.match(String(withDocs("Grep", { pattern: "x", path: `${ENV}\\bml-developer-docs` })), /bml-developer-docs/);
  assert.match(String(withDocs("Grep", { pattern: "x", glob: "*.md", path: ENV })), /metadata folder instead/);
  assert.equal(withDocs("Grep", { pattern: "x", glob: "**/metadata/*/common-variables.md", path: ENV }), null);
  assert.equal(withDocs("Bash", { command: "cat metadata/quote/common-variables.md" }), null);
  assert.match(String(withDocs("Bash", { command: "cat Widgets/DEV/bml-developer-docs/quote/*.md" })), /Blocked/);
  assert.match(String(withDocs("Bash", { command: `cat "${doc("fetchToken")}"` })), /Blocked/);
  assert.equal(withDocs("Bash", { command: `cat "${doc("priceCheck_c")}"` }), null);
  for (const glob of ["fetch*.md", "**/fetchToken.md", "[a-z]*.md", "**/quote/*.md", "*.{md,txt}", "**"]) assert.match(String(withDocs("Grep", { pattern: "x", glob, path: ENV })), /Blocked/, glob);
  assert.equal(withDocs("Grep", { pattern: "x", glob: "priceCheck_c.md", path: ENV }), null, "only the named script's document");
  for (const command of ["grep -r --include=*.md foo .", "find . -name '*.md' | xargs cat", "Get-ChildItem -Recurse -Filter *.md | Get-Content"]) assert.match(String(withDocs("Bash", { command })), /Blocked/, command);
  assert.equal(withDocs("Bash", { command: "grep -r --include=*.md foo Widgets/DEV/metadata" }), null);
  const elsewhere = (command: string) => decide({ tool_name: "Bash", tool_input: { command }, cwd: "D:\\other" }, () => [], holds, documents);
  assert.equal(elsewhere('grep -rn "bml-developer-docs" src'), null, "the folder's name alone is no read");
  assert.equal(elsewhere("cat README.md docs/*.md"), null);
});

test("a shell command cannot read All Code, also when a folder name has a space", () => {
  const rule = "Widgets/DEV/all-code/Configuration Recommended Item/servers/Rule (SLA Parts).bml";
  const bash = (command: string, lines = transcript, cwd = "C:\\work\\acme") => decide({ tool_name: "Bash", tool_input: { command }, cwd }, () => lines, holds, () => []);
  for (const command of [
    `cat "${rule}"`,
    `cat 'C:/work/acme/${rule}'`,
    `cat ${rule.replace(/ /g, "\\ ").replace(/[()]/g, "")}`,
    "grep -r bmql Widgets/DEV/all-code",
    'head "Widgets/DEV/all-code/Configuration Recommended Item"/*',
  ]) assert.ok(bash(command), command);
  assert.ok(decide({ tool_name: "PowerShell", tool_input: { command: `Get-Content "${rule}"` }, cwd: "C:\\work\\acme" }, () => [], holds, () => []));
  assert.ok(bash('cat "servers/Rule.bml"', transcript, "C:\\work\\acme\\Widgets\\DEV\\all-code\\Kind"));
  assert.equal(bash("cat Widgets/DEV/all-code/all-code-paths.txt"), null, "the list of locations holds no code");
  assert.equal(bash("grep -n all-code src/pathing.ts", [], "D:\\other"), null, "the word is not a read");

  const named = [line("user", "Explain Rule (SLA Parts) to me")];
  assert.equal(bash(`cat "${rule}"`, named), null, "a script the user named");
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: `C:\\work\\acme\\${rule}` }, cwd: "C:\\work\\acme" }, () => named, holds, () => []), null);
  assert.ok(bash(`cat "${rule}"`, [line("user", "Explain the SLA rule")]), "one word of the name is not enough");
  const other = "Widgets/DEV/developerTools/bmlLibrary/secret/secret";
  assert.ok(bash(`cat "${rule}" ${other}-meta.json`, named), "a Meta file beside the named script");
  assert.ok(bash(`cat Widgets/DEV/all-code/all-code-paths.txt ${other}.bml`), "a script beside the list of locations");
  assert.ok(bash(`cat Widgets/DEV/all-code/all-code-paths.txt; cat ${other}.bml`));
  assert.ok(bash("cat Widgets/DEV/all-code/notes.txt"), "only the list of locations is free");
  assert.ok(bash(`cat "${rule}"`, [line("user", "Explain Xrule (SLA Parts)")]), "a part of a longer name");
  assert.equal(bash("grep -rn foo docs --exclude-dir=all-code"), null);
  assert.equal(bash("rg foo docs --glob '!**/all-code/**'"), null);
  const inside = "C:\\work\\acme\\Widgets\\DEV\\all-code\\servers";
  assert.equal(bash('cat "Rule (SLA Parts).bml"', named, inside), null, "the named script, from its own folder");
  assert.ok(bash('cat "Rule (SLA Parts).bml" Other.bml', named, inside));
  assert.ok(bash("cat *", named, inside));
  assert.ok(bash(`cat "${rule}" ${UTIL.replace(/\\/g, "/")}`, named), "another script beside the named one");
});

test("All Code is customer code", () => {
  assert.ok(isCustomerCode("C:\\ws\\acme\\dev\\all-code\\Kind\\Rule.bml"));
  assert.ok(isCustomerCode("all-code/Rule.bml"));
  assert.ok(!isCustomerCode("notes/Rule.bml"));
});

test("the Open Workspace is protected like All Code, with the CPQ version and the metadata beside a copy", () => {
  const copy = "C:\\ws\\acme\\dev\\open-workspace\\Commerce Process\\Quotes\\Rule\\Check It";
  for (const end of [".bml", "-meta.json", "-cpq.json"]) {
    assert.ok(isCustomerCode(copy + end), end);
    const readFile = (lines: string[]) => decide({ tool_name: "Read", tool_input: { file_path: copy + end }, cwd: "C:\\ws" }, () => lines, () => true, () => []);
    assert.ok(readFile([]), end);
    assert.equal(readFile([line("user", "Explain Check It to me")]), null, `named: ${end}`);
  }
  assert.ok(!isCustomerCode("C:\\ws\\notes\\a-cpq.json"));
  const bash = (command: string, cwd = "C:\\work\\acme") => decide({ tool_name: "Bash", tool_input: { command }, cwd }, () => transcript, holds, () => []);
  for (const command of ["grep -r bmql Widgets/DEV/open-workspace", 'cat "Widgets/DEV/open-workspace/Kind/Rule-cpq.json"', "cat Widgets/DEV/open-workspace/Kind/*"]) assert.ok(bash(command), command);
  assert.ok(bash('cat "Rule.bml"', "C:\\work\\acme\\Widgets\\DEV\\open-workspace\\Kind"));
  assert.equal(bash("grep -rn foo docs --exclude-dir=open-workspace"), null);
  const grep = (glob: string) => decide({ tool_name: "Grep", tool_input: { pattern: "x", path: "C:\\work\\acme", glob } , cwd: "C:\\work\\acme" }, () => [], () => true, () => []);
  const inside = "C:\\work\\acme\\Widgets\\DEV\\open-workspace\\Kind";
  for (const file of ["Rule-cpq.json", "Rule-meta.json", "'My Rule-cpq.json'"]) assert.ok(bash(`cat ${file}`, inside), file);
  assert.ok(bash("grep -r --include=*-cpq.json foo .", "C:\\work\\acme\\Widgets\\DEV"));
  assert.ok(decide({ tool_name: "Grep", tool_input: { pattern: "x", path: `${inside}\\Quote 2.0` }, cwd: "C:\\ws" }, () => [], () => false, () => []), "a folder with a dot");
  assert.ok(grep("**/*-cpq.json"));
  assert.ok(decide({ tool_name: "Grep", tool_input: { pattern: "x", path: `${copy}-cpq.json` }, cwd: "C:\\ws" }, () => [], () => true, () => []), "one file by its path");
});
