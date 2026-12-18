// Claude Code as a summary source: arguments, discovery, and running a fake CLI. No real Claude call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeCliArgs, claudeCliCandidates, findClaudeCli, runClaudePrompt } from "../../src/shared/claude-cli.ts";

test("the CLI runs one-shot with no tools and no MCP servers", () => {
  const args = claudeCliArgs();
  assert.equal(args[0], "-p");
  assert.equal(args[args.indexOf("--tools") + 1], "", "every tool is switched off");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.equal(args[args.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
  assert.equal(args[args.indexOf("--model") + 1], "haiku");
});

test("discovery prefers the Claude Code extension's binary, then the user install", () => {
  const list = claudeCliCandidates("C:\\ext\\anthropic.claude-code", "C:\\Users\\me", true);
  assert.match(list[0], /anthropic\.claude-code[\\/]resources[\\/]native-binary[\\/]claude\.exe$/);
  assert.match(list[1], /\.local[\\/]bin[\\/]claude\.exe$/);
  assert.equal(claudeCliCandidates(undefined, "/home/me", false)[0], join("/home/me", ".local", "bin", "claude"));
  assert.equal(findClaudeCli(["Z:\\nope\\claude.exe"]), undefined);
});

const dir = mkdtempSync(join(tmpdir(), "fake-claude-"));
const fake = join(dir, "fake.js");
writeFileSync(fake, `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{if(s.includes("FAIL")){process.stderr.write("bad");process.exit(3)}if(s.includes("HANG"))setTimeout(()=>{},60000);else process.stdout.write("  Summary: "+s.length+"  ")});`);

test("runClaudePrompt sends the prompt on stdin and returns trimmed stdout", async () => {
  assert.equal(await runClaudePrompt(process.execPath, "abcde", { prefixArgs: [fake], args: [] }), "Summary: 5");
});

test("runClaudePrompt rejects on a failing exit, a timeout and an abort", async () => {
  await assert.rejects(runClaudePrompt(process.execPath, "FAIL", { prefixArgs: [fake], args: [] }), /exited with 3: bad/);
  await assert.rejects(runClaudePrompt(process.execPath, "HANG", { prefixArgs: [fake], args: [], timeoutMs: 300 }));
  const controller = new AbortController();
  const run = runClaudePrompt(process.execPath, "HANG", { prefixArgs: [fake], args: [], signal: controller.signal });
  controller.abort();
  await assert.rejects(run);
});
