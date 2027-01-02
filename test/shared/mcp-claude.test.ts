// MCP protocol and Claude Code setup (CAPABILITIES.md A1). Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { absoluteFilePath, chooseBridge, claudeToolName, handleMcpMessage, toolsFromManifest } from "../../src/shared/mcp-protocol.ts";
import { buildClaudeAgent, buildClaudeSkill, hasMcpServer, mcpServerEntry, toClaudeWording, toolReferenceMap, upsertMcpServer } from "../../src/shared/claude-setup.ts";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const tools = toolsFromManifest(manifest);
const refs = toolReferenceMap(manifest);

test("MCP tools are the package.json language model tools", () => {
  assert.equal(tools.length, manifest.contributes.languageModelTools.length);
  for (const t of tools) {
    assert.match(t.name, /^argano_bml_/);
    assert.ok(t.description.length > 20, t.name);
    assert.equal((t.inputSchema as { type?: string }).type, "object", t.name);
  }
});

test("initialize, tools/list, tools/call and notifications", async () => {
  const calls: string[] = [];
  const call = async (name: string, input: Record<string, unknown>) => {
    calls.push(`${name}:${String(input.query)}`);
    return "ok";
  };
  const init = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, tools, call, "9.9.9");
  assert.equal((init?.result as { protocolVersion: string }).protocolVersion, "2025-06-18");
  assert.equal(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, tools, call, "1"), null);
  const list = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tools, call, "1");
  assert.equal((list?.result as { tools: unknown[] }).tools.length, tools.length);
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "argano_bml_find_attribute", arguments: { query: "widget price" } } }, tools, call, "1");
  assert.deepEqual(res?.result, { content: [{ type: "text", text: "ok" }] });
  assert.deepEqual(calls, ["argano_bml_find_attribute:widget price"]);
  const unknown = await handleMcpMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "rm_rf" } }, tools, call, "1");
  assert.equal((unknown?.error as { code: number }).code, -32602);
  const failing = await handleMcpMessage({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "argano_bml_validate", arguments: {} } }, tools, async () => { throw new Error("boom"); }, "1");
  assert.equal((failing?.result as { isError: boolean }).isError, true);
  assert.equal(((await handleMcpMessage({ jsonrpc: "2.0", id: 6, method: "nope" }, tools, call, "1"))?.error as { code: number }).code, -32601);
});

test("chooseBridge picks the window holding the file, then cwd, then the only one", () => {
  const a = { pid: 1, port: 1, token: "a", folders: ["C:\\work\\acme"] };
  const b = { pid: 2, port: 2, token: "b", folders: ["C:\\work\\globex"] };
  assert.equal(chooseBridge([a, b], "C:\\work\\acme", "C:\\work\\globex\\DEV\\x.bml"), b);
  assert.equal(chooseBridge([a, b], "C:\\work\\Acme\\sub"), a);
  assert.equal(chooseBridge([a], "D:\\elsewhere"), a);
  assert.match(String(chooseBridge([a, b], "D:\\elsewhere")), /Several VS Code windows/);
  assert.match(String(chooseBridge([], "D:\\x")), /not running/);
  assert.notEqual(chooseBridge([a, b], "C:\\work\\acmeother"), a);
});

test("absoluteFilePath resolves relative paths against cwd", () => {
  const out = absoluteFilePath({ filePath: "DEV/x.bml" }, "/work/acme");
  assert.match(String(out.filePath).replace(/\\/g, "/"), /\/work\/acme\/DEV\/x\.bml$/);
  assert.deepEqual(absoluteFilePath({ query: "x" }, "/w"), { query: "x" });
});

test("upsertMcpServer adds, keeps other keys, is idempotent and refuses damaged files", () => {
  const entry = mcpServerEntry("C:\\Code\\Code.exe", "C:\\ext\\dist\\mcp.cjs");
  const before = JSON.stringify({ numStartups: 3, mcpServers: { other: { command: "x" } } });
  const after = upsertMcpServer(before, entry);
  assert.ok(after !== null);
  const parsed = JSON.parse(after);
  assert.equal(parsed.numStartups, 3);
  assert.deepEqual(parsed.mcpServers.other, { command: "x" });
  assert.equal(parsed.mcpServers["argano-bml"].env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(upsertMcpServer(after, entry), null);
  assert.ok(hasMcpServer(after));
  assert.equal(hasMcpServer(before), false);
  assert.ok(upsertMcpServer(null, entry));
  assert.throws(() => upsertMcpServer("{ broken", entry));
  assert.throws(() => upsertMcpServer("[1]", entry));
});

test("Claude wording names the MCP tools instead of Copilot #references", () => {
  assert.equal(refs.get("bmlMetadata"), claudeToolName("argano_bml_find_metadata"));
  const out = toClaudeWording("In VS Code, call the `#bmlMetadata` tool (`argano_bml_find_metadata`) first.\n- **VS Code tools:** `#bmlValidate`", refs);
  assert.equal(out, "Call the `mcp__argano-bml__argano_bml_find_metadata` tool first.\n- **BML tools (MCP):** `mcp__argano-bml__argano_bml_validate`");
});

test("the Claude skill and subagent built from the shipped files mention no Copilot-only names", () => {
  const rules = readFileSync("resources/ai/bml.instructions.md", "utf8");
  const skill = buildClaudeSkill("C:\\ext", rules, refs);
  assert.match(skill, /^---\nname: argano-bml\ndescription: /);
  assert.doesNotMatch(skill, /#bml[A-Z]/);
  assert.match(skill, /mcp__argano-bml__argano_bml_find_metadata/);
  const agent = buildClaudeAgent(readFileSync("resources/ai/bml-developer.agent.md", "utf8"), refs, rules);
  assert.match(agent, /# BML rules/);
  assert.match(agent, /stringbuilder\(\)/, "the subagent carries the string builder rule");
  assert.match(agent, /every warning/);
  assert.match(agent, /^---\nname: bml-developer\n/);
  const toolsLine = /^tools: (.+)$/m.exec(agent)?.[1] ?? "";
  for (const t of ["Read", "Edit", "mcp__argano-bml__argano_bml_validate", "mcp__argano-bml__argano_bml_find_attribute"]) assert.ok(toolsLine.split(", ").includes(t), t);
  for (const name of toolsLine.split(", ").filter((t) => t.startsWith("mcp__"))) assert.ok(tools.some((t) => claudeToolName(t.name) === name), name);
  assert.doesNotMatch(agent, /#bml[A-Z]|argano\.argano-oracle-cpq-bml\//);
  assert.doesNotMatch(skill + agent, /in VS Code\)/);
});

test("the Claude subagent carries the rules itself instead of loading them again with the rules tool", () => {
  const agent = buildClaudeAgent(readFileSync("resources/ai/bml-developer.agent.md", "utf8"), refs, readFileSync("resources/ai/bml.instructions.md", "utf8"));
  const steps = agent.slice(agent.indexOf("You are a BML developer"), agent.indexOf("# BML rules"));
  assert.doesNotMatch(steps, /argano_bml_get_rules/);
  assert.match(steps, /1\. \*\*Load the BML rules\.\*\* Follow every rule in the BML rules section below\./);
});

test("every contributed tool has a handler for the MCP bridge", () => {
  const handlers = readFileSync("src/client/ai-setup.ts", "utf8") + readFileSync("src/client/ai-tools.ts", "utf8");
  for (const t of tools) assert.match(handlers, new RegExp(`^\\s+${t.name}: (async|\\(input\\))`, "m"), `${t.name} has no MCP handler`);
});

test("no shipped AI text lets the agent read existing workspace code for patterns", () => {
  for (const f of ["resources/ai/bml.instructions.md", "resources/ai/INDEX.md", "resources/ai/bml-developer.agent.md"]) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /when you need a control-flow pattern/, f);
  }
  const agent = buildClaudeAgent(readFileSync("resources/ai/bml-developer.agent.md", "utf8"), refs, readFileSync("resources/ai/bml.instructions.md", "utf8"));
  assert.match(agent, /for names or for patterns/);
  assert.match(agent, /Never read existing workspace `\.bml`/);
});

test("the shipped AI rules forbid reading the CPQ users, which are personal data", () => {
  const rules = readFileSync("resources/ai/bml.instructions.md", "utf8");
  const agent = buildClaudeAgent(readFileSync("resources/ai/bml-developer.agent.md", "utf8"), refs, rules);
  for (const text of [rules, agent]) assert.match(text, /Never read, search or list `users-and-groups\/`\*\*, also when the user names a file there/);
  assert.match(readFileSync("resources/ai/INDEX.md", "utf8"), /Never read or search `users-and-groups\/`/);
});

test("the shipped AI rules forbid reading the saved reviews file, which holds customer code", () => {
  const rules = readFileSync("resources/ai/bml.instructions.md", "utf8");
  assert.match(rules, /Never read `metadata\/script-reviews\.json`/);
  const agent = buildClaudeAgent(readFileSync("resources/ai/bml-developer.agent.md", "utf8"), refs, rules);
  assert.match(agent, /Never read `metadata\/script-reviews\.json`/);
  assert.match(agent, /Never read `bml-developer-docs\/`/);
  for (const f of ["resources/ai/bml.instructions.md", "resources/ai/INDEX.md", "resources/ai/bml-developer.agent.md"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /open[^.]*script-reviews\.json[^.]*to (learn|copy|see)/i, f);
  }
});
