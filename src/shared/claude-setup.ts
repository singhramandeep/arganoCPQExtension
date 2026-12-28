// Claude Code setup (CAPABILITIES.md A1): the files the extension writes in the user's home folder so Claude Code
// gets the same BML rules, tools and agent as Copilot. Pure: the caller reads and writes the files.
//   ~/.claude.json                         mcpServers["argano-bml"] (user scope, like `claude mcp add --scope user`)
//   ~/.claude/skills/argano-bml/SKILL.md   the BML rules
//   ~/.claude/agents/bml-developer.md      the BML Developer agent as a Claude subagent
// Nothing is written into the customer workspace.

import { MCP_SERVER_NAME, claudeToolName } from "./mcp-protocol.ts";

export interface McpServerEntry {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
}

/** The stdio entry: VS Code's own runtime runs dist/mcp.cjs, so no separate Node.js install is needed. */
export function mcpServerEntry(runtimePath: string, scriptPath: string): McpServerEntry {
  return { type: "stdio", command: runtimePath, args: [scriptPath], env: { ELECTRON_RUN_AS_NODE: "1" } };
}

/**
 * Adds or updates our server in the text of ~/.claude.json. Returns the new text, or null when nothing changes.
 * Throws when the file is not a JSON object, so a damaged file is never overwritten.
 */
export function upsertMcpServer(existing: string | null, entry: McpServerEntry): string | null {
  const text = existing ?? "";
  const config: unknown = text.trim() === "" ? {} : JSON.parse(text);
  if (config === null || typeof config !== "object" || Array.isArray(config)) throw new Error("~/.claude.json is not a JSON object");
  const root = config as Record<string, unknown>;
  const servers = root.mcpServers && typeof root.mcpServers === "object" && !Array.isArray(root.mcpServers) ? (root.mcpServers as Record<string, unknown>) : {};
  if (JSON.stringify(servers[MCP_SERVER_NAME]) === JSON.stringify(entry)) return null;
  root.mcpServers = { ...servers, [MCP_SERVER_NAME]: entry };
  return `${JSON.stringify(root, null, 2)}\n`;
}

/** True when ~/.claude.json already has our server (any version). */
export function hasMcpServer(existing: string | null): boolean {
  try {
    const servers = (JSON.parse(existing ?? "") as { mcpServers?: Record<string, unknown> }).mcpServers;
    return servers !== undefined && servers !== null && typeof servers === "object" && MCP_SERVER_NAME in servers;
  } catch {
    return false;
  }
}

/** `#bmlMetadata` → `mcp__argano-bml__argano_bml_find_metadata`, from package.json toolReferenceName. */
export function toolReferenceMap(manifest: unknown): Map<string, string> {
  const list = (manifest as { contributes?: { languageModelTools?: { name?: unknown; toolReferenceName?: unknown }[] } })?.contributes?.languageModelTools ?? [];
  const map = new Map<string, string>();
  for (const t of list) {
    if (typeof t.name === "string" && typeof t.toolReferenceName === "string") map.set(t.toolReferenceName, claudeToolName(t.name));
  }
  return map;
}

/** Rewrites Copilot wording (`#bmlX`, "In VS Code, call …") to the Claude Code MCP tool names. */
export function toClaudeWording(markdown: string, refs: Map<string, string>): string {
  return markdown
    .replace(/#(bml[A-Za-z]+)/g, (whole, ref: string) => refs.get(ref) ?? whole)
    .replace(/In VS Code, call the /g, "Call the ")
    .replace(/\*\*VS Code tools:\*\*/g, "**BML tools (MCP):**")
    .replace(/ \(`argano_bml_[a-z_]+`\)/g, "");
}

function splitFrontmatter(markdown: string): { front: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  return match ? { front: match[1], body: markdown.slice(match[0].length) } : { front: "", body: markdown };
}

export function buildClaudeSkill(extensionPath: string, rulesMarkdown: string, refs: Map<string, string>): string {
  const base = extensionPath.replace(/\\/g, "/");
  return [
    "---",
    "name: argano-bml",
    "description: Oracle CPQ BML rules from the Oracle CPQ BML Workbench extension. Use for any .bml file, BML script, Commerce or Util library, or Oracle CPQ question.",
    "---",
    "",
    "<!-- Written by the Oracle CPQ BML Workbench extension. It is rewritten on update: change the extension settings, not this file. -->",
    "",
    `Bundled BML knowledge index: \`${base}/resources/ai/INDEX.md\``,
    `Topics folder: \`${base}/resources/topics/\``,
    "",
    "Use the `argano-bml` MCP tools first: they read this environment's own metadata. Search `**/metadata/*/common-variables.md` only when the tools are not available.",
    "",
    toClaudeWording(splitFrontmatter(rulesMarkdown).body, refs).trim(),
    "",
  ].join("\n");
}

const CLAUDE_BUILTIN_TOOLS = ["Read", "Edit", "Write", "Grep", "Glob", "TodoWrite"];

/** With the rules inside the subagent, its "load the rules" step points at them instead of the rules tool. */
function useEmbeddedRules(body: string): string {
  return body
    .replace("They come from `#bmlRules`:", "They are in the BML rules section below:")
    .replace("Call `#bmlRules` once and follow every rule it returns.", "Follow every rule in the BML rules section below.");
}

/**
 * The Copilot custom agent (resources/ai/bml-developer.agent.md) as a Claude Code subagent.
 * A Claude subagent sees only its own file (Copilot attaches the rules to .bml work by itself), so the rules go inside it.
 */
export function buildClaudeAgent(agentMarkdown: string, refs: Map<string, string>, rulesMarkdown = ""): string {
  const { front, body } = splitFrontmatter(agentMarkdown);
  const description = /^description:\s*(.+)$/m.exec(front)?.[1]?.trim() ?? "Writes and fixes Oracle CPQ BML scripts.";
  const extensionTools = [...front.matchAll(/\/(bml[A-Za-z]+)\s*$/gm)].map((m) => refs.get(m[1])).filter((t): t is string => t !== undefined);
  return [
    "---",
    "name: bml-developer",
    `description: ${description} Use it for any Oracle CPQ BML (.bml) task.`,
    `tools: ${[...CLAUDE_BUILTIN_TOOLS, ...extensionTools].join(", ")}`,
    "---",
    "",
    "<!-- Written by the Oracle CPQ BML Workbench extension. It is rewritten on update. -->",
    "",
    toClaudeWording(rulesMarkdown.trim() === "" ? body : useEmbeddedRules(body), refs).trim(),
    "",
    ...(rulesMarkdown.trim() === "" ? [] : ["# BML rules (follow all of them)", "", toClaudeWording(splitFrontmatter(rulesMarkdown).body, refs).trim(), ""]),
  ].join("\n");
}

// ---- The PreToolUse hook that stops reading existing customer BML (dist/claude-hook.cjs) ----

export const HOOK_MATCHER = "Read|Grep|Bash|PowerShell";

/** A wrapper Claude Code can run as a plain command: it starts the hook with VS Code's runtime in Node mode. */
export function hookWrapper(windows: boolean, runtimePath: string, scriptPath: string): { name: string; content: string } {
  return windows
    ? { name: "claude-hook.cmd", content: `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${runtimePath}" "${scriptPath}"\r\n` }
    : { name: "claude-hook.sh", content: `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${runtimePath}" "${scriptPath}"\n` };
}

const isOurHook = (group: unknown): boolean =>
  JSON.stringify(group ?? "").includes(".argano-bml") && JSON.stringify(group ?? "").includes("claude-hook");

/**
 * Adds our PreToolUse hook to the text of ~/.claude/settings.json, or removes it when `command` is null.
 * Keeps every other setting and hook. Returns the new text, or null when nothing changes. Throws on a damaged file.
 */
export function upsertClaudeHook(existing: string | null, command: string | null): string | null {
  const text = existing ?? "";
  const config: unknown = text.trim() === "" ? {} : JSON.parse(text);
  if (config === null || typeof config !== "object" || Array.isArray(config)) throw new Error("~/.claude/settings.json is not a JSON object");
  const root = config as Record<string, unknown>;
  const hooks = root.hooks && typeof root.hooks === "object" && !Array.isArray(root.hooks) ? (root.hooks as Record<string, unknown>) : {};
  const pre = Array.isArray(hooks.PreToolUse) ? (hooks.PreToolUse as unknown[]) : [];
  const others = pre.filter((g) => !isOurHook(g));
  const next = command === null ? others : [...others, { matcher: HOOK_MATCHER, hooks: [{ type: "command", command, timeout: 15 }] }];
  if (JSON.stringify(next) === JSON.stringify(pre)) return null;
  if (next.length === 0) {
    const { PreToolUse: _removed, ...rest } = hooks;
    root.hooks = rest;
  } else root.hooks = { ...hooks, PreToolUse: next };
  return `${JSON.stringify(root, null, 2)}\n`;
}
