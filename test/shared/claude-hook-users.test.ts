// The Claude Code hook never lets the AI read the stored CPQ users and groups, also when the user names a file there. Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide } from "../../src/shared/claude-hook-policy.ts";
import { HOOK_MATCHER } from "../../src/shared/claude-setup.ts";

const WORKSPACE = "C:\\work\\acme";
const ENV = `${WORKSPACE}\\Widgets\\DEV`;
const USERS = `${ENV}\\users-and-groups`;
const NAMED = [JSON.stringify({ message: { role: "user", content: "Read users-and-groups.json and changes.json in users-and-groups" } })];

/** An environment with users, and without any code, so that no other rule of the hook can be the one that refuses. */
const holdsUsers = (dir: string): boolean => {
  const at = dir.replace(/\//g, "\\").replace(/\\$/, "").toLowerCase();
  return [WORKSPACE, `${WORKSPACE}\\Widgets`, ENV].some((folder) => folder.toLowerCase() === at);
};
const run = (tool_name: string, tool_input: Record<string, unknown>, cwd = WORKSPACE): string | null => decide({ tool_name, tool_input, cwd }, () => NAMED, () => false, () => [], holdsUsers);
const refused = (tool: string, input: Record<string, unknown>, cwd?: string): void => assert.match(String(run(tool, input, cwd)), /personal data/, JSON.stringify(input));
const allowed = (tool: string, input: Record<string, unknown>, cwd?: string): void => assert.equal(run(tool, input, cwd), null, JSON.stringify(input));

test("Read: no file of the folder, also when the user names it", () => {
  for (const file of ["users-and-groups.json", "changes.json", ".gitignore", "users-and-groups.json.12.part"]) refused("Read", { file_path: `${USERS}\\${file}` });
  refused("Read", { file_path: "/ws/Widgets/DEV/Users-And-Groups/changes.json" });
  refused("Read", { file_path: `${ENV}\\USERS-~1\\changes.json` });
  refused("Read", { file_path: "changes.json" }, USERS);
  allowed("Read", { file_path: `${ENV}\\metadata\\quote\\attributes.json` });
  allowed("Read", { file_path: "C:\\repo\\src\\client\\commands\\users-and-groups.ts" });
});

test("Grep: not in the folder, and not from above it", () => {
  refused("Grep", { pattern: "x", path: USERS });
  refused("Grep", { pattern: "x" }, USERS);
  refused("Grep", { pattern: "x", path: `${ENV}\\metadata\\..` });
  for (const glob of ["**/users-and-groups/**", "{users-and-groups,metadata}/*.json"]) refused("Grep", { pattern: "x", glob, path: "D:\\other" });
  for (const glob of ["", "*", "**", "*.json", "**/*.json", "users*/*", "**/change?.json", "*.{md,json}", "*/*.js*", "!*.md", "*.md *.json", "*.md,*.json", "metadata/../**/*.json", "metadata/../users*/*.json"]) refused("Grep", { pattern: "x", glob, path: ENV });
  for (const glob of ["*.md", "**/metadata/*/attributes.json", "metadata/*.json", "**/metadata/**/*.json", "**/common-variables.md", "*.{ts,md}"]) allowed("Grep", { pattern: "x", glob, path: ENV });
  refused("Grep", { pattern: "x", type: "json", path: ENV });
  allowed("Grep", { pattern: "x", path: `${ENV}\\metadata\\quote` });
  allowed("Grep", { pattern: "x" }, "D:\\other");
});

test("Glob: not in the folder, and not from above it", () => {
  assert.ok(HOOK_MATCHER.split("|").includes("Glob"), "Claude Code asks the hook before this tool");
  refused("Glob", { pattern: "*", path: USERS });
  refused("Glob", { pattern: "**/users-and-groups/*" }, "D:\\other");
  refused("Glob", { pattern: `${ENV.replace(/\\/g, "/")}/**/*.json` }, "D:\\other");
  for (const pattern of ["**/*.json", "Widgets/DEV/user*/*", "**/changes.json"]) refused("Glob", { pattern });
  for (const pattern of ["**/metadata/*/common-variables.md", "**/*.md", "Widgets/DEV/metadata/*.json"]) allowed("Glob", { pattern });
  allowed("Glob", { pattern: "**/*.json" }, "D:\\other");
});

const REFUSED_COMMANDS = [
  "cat Widgets/DEV/users-and-groups/users-and-groups.json",
  `type "${USERS}\\changes.json"`,
  "jq . Widgets/DEV/users-and-groups/changes.json",
  "cp -r Widgets/DEV/users-and-groups /tmp/x",
  "python3 -c \"print(open('Widgets/DEV/users-and-groups/changes.json').read())\"",
  "cd Widgets/DEV/users-and-groups && cat *",
  "cd Widgets/DEV; cd users-and-groups; cat changes.json",
  "U=users-and-groups; cat Widgets/DEV/$U/changes.json",
  "ls Widgets/DEV/users-and-groups && grep -rn x Widgets/DEV",
  "echo Widgets/DEV/users-and-groups/changes.json | xargs cat",
  "cat Widgets/DEV/users*/*.json",
  "cat Widgets/*/*/changes.json",
  "head -5 Widgets/DEV/*/*",
  "grep -r jones .",
  "grep -rn jones Widgets/DEV",
  "grep -rn -A 3 jones",
  "grep -rn --include=*.json jones .",
  "cd Widgets && grep -r jones DEV",
  "rg jones",
  "rg -t json jones",
  "rg --color never jones",
  "rg -g '*.json' jones Widgets",
  "rg -g 'metadata/../**/*.json' jones Widgets/DEV",
  "findstr /s jones *.json",
  "find . -name '*.json' | xargs cat",
  "find . -type f -exec cat {} +",
  "find . -not -name '*.md' | xargs cat",
];
const ALLOWED_COMMANDS = [
  "ls Widgets/DEV/users-and-groups | head -5",
  'git commit -m "Hide the folder Widgets/DEV/users-and-groups/"',
  "git check-ignore Widgets/DEV/users-and-groups/changes.json",
  'grep -rn "users-and-groups" src',
  "cat src/client/commands/users-and-groups.ts",
  "grep -rn jones Widgets/DEV/metadata",
  "grep -rn jones . --include=*.md",
  "grep -rn jones . --exclude-dir=users-and-groups",
  "rg jones -g '!**/users-and-groups/**'",
  "rg -t md jones",
  "cat notes.txt | rg jones",
  "cat Widgets/DEV/metadata/q*/attributes.json",
  "find . -name '*.md' | xargs cat",
  "cat package.json",
  "npm test | tail -5",
];

test("shell commands: not by name, not by wildcard, not by a search from above", () => {
  for (const command of REFUSED_COMMANDS) refused("Bash", { command });
  for (const command of ALLOWED_COMMANDS) allowed("Bash", { command });
  refused("PowerShell", { command: "Get-ChildItem -Recurse -Filter *.json | Get-Content" });
  refused("PowerShell", { command: "gci Widgets -Recurse -File | Select-String jones" });
  refused("PowerShell", { command: "Get-Content Widgets\\DEV\\*\\changes.json" });
  allowed("PowerShell", { command: "Get-ChildItem -Recurse -Include *.md,*.txt | Get-Content" });
  refused("Bash", { command: "cat changes.json" }, USERS);
});

test("without stored users, searches are as free as before", () => {
  const elsewhere = (tool_name: string, tool_input: Record<string, unknown>) => decide({ tool_name, tool_input, cwd: "D:\\other" }, () => [], () => false, () => [], () => false);
  for (const command of ["grep -r jones .", "rg jones", "find . -type f | xargs cat"]) assert.equal(elsewhere("Bash", { command }), null, command);
  assert.equal(elsewhere("Grep", { pattern: "x" }), null);
});

test("the program finds the folder on disk, and lets every call through that it cannot judge", () => {
  const workspace = mkdtempSync(join(tmpdir(), "bml-hook-users-"));
  const ask = (input: string): string => {
    const { status, stdout } = spawnSync(process.execPath, ["src/mcp/claude-hook.ts"], { input, encoding: "utf8" });
    assert.equal(status, 0);
    return stdout;
  };
  const search = JSON.stringify({ tool_name: "Grep", tool_input: { pattern: "x" }, cwd: workspace });
  try {
    const folder = join(workspace, "Acme", "DEV", "users-and-groups");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SPEC.md"), "");
    assert.equal(ask(search), "", "a folder of that name without the data");
    writeFileSync(join(folder, "users-and-groups.json"), "{}");
    assert.match(ask(search), /"deny".*personal data/);
    assert.equal(ask("{ not json"), "");
    assert.equal(ask(JSON.stringify({ tool_name: "Grep", tool_input: null, cwd: 5 })), "");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
