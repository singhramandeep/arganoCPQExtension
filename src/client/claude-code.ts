// Claude Code support (CAPABILITIES.md A1). Starts the MCP bridge in every window, and on the user's yes writes:
//   ~/.claude.json mcpServers["argano-bml"], ~/.claude/skills/argano-bml/SKILL.md, ~/.claude/agents/bml-developer.md.
// After that it keeps them current on each start (new version path, changed AI settings). Never writes to the workspace.

import * as vscode from "vscode";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { composeRulesFromSettings } from "./ai-setup.ts";
import { buildClaudeAgent, buildClaudeSkill, copilotHookFile, hasMcpServer, hookWrapper, mcpServerEntry, toolReferenceMap, upsertClaudeHook, upsertMcpServer, writeHookWrapper } from "../shared/claude-setup.ts";
import { showErrorMessage } from "./dialogs.ts";
import { writeFileIfChanged } from "./user-file.ts";
import { startMcpBridge } from "./mcp-bridge.ts";
import type { ToolHandlers } from "./mcp-bridge.ts";

const STATE_KEY = "argano.bml.claudeCode.setup";
const CLAUDE_EXTENSION_ID = "anthropic.claude-code";

const claudeJsonPath = (): string => join(homedir(), ".claude.json");
const skillPath = (): string => join(homedir(), ".claude", "skills", "argano-bml", "SKILL.md");
const agentPath = (): string => join(homedir(), ".claude", "agents", "bml-developer.md");
const settingsPath = (): string => join(homedir(), ".claude", "settings.json");

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const versionOf = (context: vscode.ExtensionContext): string => String((context.extension.packageJSON as { version?: string }).version);

/** Writes the program that asks whether an assistant may write a script. Returns its command. */
function writeWriteHook(context: vscode.ExtensionContext, changed: string[]): string {
  const wrapper = writeHookWrapper(process.platform === "win32", process.execPath, context.asAbsolutePath(join("dist", "assistant-write-hook.cjs")));
  const path = join(homedir(), ".argano-bml", wrapper.name);
  mkdirSync(join(homedir(), ".argano-bml"), { recursive: true });
  if (writeFileIfChanged(path, wrapper.content)) changed.push(`~/.argano-bml/${wrapper.name}`);
  if (process.platform !== "win32") chmodSync(path, 0o755);
  return `"${path}"`;
}

/** The hook for Copilot: only with an access service, and only where Copilot is used. */
function updateCopilotHook(context: vscode.ExtensionContext, asksAboutWrites: boolean): string[] {
  const changed: string[] = [];
  const path = join(homedir(), ".copilot", "hooks", "argano-bml.json");
  if (!asksAboutWrites) {
    if (existsSync(path)) {
      rmSync(path, { force: true });
      changed.push("~/.copilot/hooks/argano-bml.json (removed)");
    }
    return changed;
  }
  if (vscode.extensions.getExtension("GitHub.copilot-chat") === undefined && !existsSync(join(homedir(), ".copilot"))) return changed;
  const command = `${writeWriteHook(context, changed)} copilot ${versionOf(context)}`;
  mkdirSync(join(homedir(), ".copilot", "hooks"), { recursive: true });
  if (writeFileIfChanged(path, copilotHookFile(command))) changed.push("~/.copilot/hooks/argano-bml.json");
  return changed;
}

/** Writes all three files. Returns what changed. Throws on a damaged ~/.claude.json, leaving it untouched. */
function writeClaudeFiles(context: vscode.ExtensionContext, asksAboutWrites: boolean): string[] {
  const changed: string[] = [];
  const manifest = context.extension.packageJSON as unknown;
  const refs = toolReferenceMap(manifest);

  const entry = mcpServerEntry(process.execPath, context.asAbsolutePath(join("dist", "mcp.cjs")));
  const updated = upsertMcpServer(readOrNull(claudeJsonPath()), entry);
  if (updated !== null) {
    const temp = `${claudeJsonPath()}.argano-${process.pid}.tmp`;
    writeFileSync(temp, updated, "utf8");
    renameSync(temp, claudeJsonPath());
    changed.push("~/.claude.json (MCP server argano-bml)");
  }

  const cfg = vscode.workspace.getConfiguration("argano.bml");
  const rules = composeRulesFromSettings(context.asAbsolutePath("resources"), true);
  if (writeFileIfChanged(skillPath(), buildClaudeSkill(context.extensionPath, rules, refs))) changed.push("~/.claude/skills/argano-bml/SKILL.md");

  const agent = readFileSync(context.asAbsolutePath(join("resources", "ai", "bml-developer.agent.md")), "utf8");
  if (writeFileIfChanged(agentPath(), buildClaudeAgent(agent, refs, rules))) changed.push("~/.claude/agents/bml-developer.md");

  // The hook that stops Claude reading existing customer BML for names or patterns (setting argano.bml.ai.claudeBlockCustomerCode).
  let command: string | null = null;
  if (cfg.get<boolean>("ai.claudeBlockCustomerCode", true)) {
    const wrapper = hookWrapper(process.platform === "win32", process.execPath, context.asAbsolutePath(join("dist", "claude-hook.cjs")));
    const wrapperPath = join(homedir(), ".argano-bml", wrapper.name);
    mkdirSync(join(homedir(), ".argano-bml"), { recursive: true });
    if (writeFileIfChanged(wrapperPath, wrapper.content)) changed.push(`~/.argano-bml/${wrapper.name}`);
    if (process.platform !== "win32") chmodSync(wrapperPath, 0o755);
    command = `"${wrapperPath}"`;
  }
  const settings = upsertClaudeHook(readOrNull(settingsPath()), command, asksAboutWrites ? `${writeWriteHook(context, changed)} claudeCode ${versionOf(context)}` : null);
  if (settings !== null) {
    mkdirSync(join(homedir(), ".claude"), { recursive: true });
    const temp = `${settingsPath()}.argano-${process.pid}.tmp`;
    writeFileSync(temp, settings, "utf8");
    renameSync(temp, settingsPath());
    changed.push(`~/.claude/settings.json (the BML hooks)`);
  }
  return changed;
}

/** Command: BML: Set Up Claude Code. */
export async function setupClaudeCodeCommand(context: vscode.ExtensionContext, output: vscode.OutputChannel, asksAboutWrites: boolean): Promise<void> {
  try {
    const changed = writeClaudeFiles(context, asksAboutWrites);
    await context.globalState.update(STATE_KEY, "done");
    output.appendLine(`Claude Code setup: ${changed.length === 0 ? "already current" : changed.join(", ")}`);
    await vscode.window.showInformationMessage(
      "Claude Code is set up for BML: the argano-bml MCP tools, the argano-bml skill and the bml-developer agent. Start a new Claude Code conversation to use them.",
    );
  } catch (error) {
    output.appendLine(`Claude Code setup failed: ${error instanceof Error ? error.message : String(error)}`);
    await showErrorMessage(`Could not set up Claude Code: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function claudeCodePresent(): boolean {
  return vscode.extensions.getExtension(CLAUDE_EXTENSION_ID) !== undefined || existsSync(join(homedir(), ".claude"));
}

export function registerClaudeCode(context: vscode.ExtensionContext, handlers: ToolHandlers, output: vscode.OutputChannel, asksAboutWrites: boolean): void {
  startMcpBridge(context, handlers, output);

  const refresh = (): void => {
    try {
      const changed = writeClaudeFiles(context, asksAboutWrites);
      if (changed.length > 0) output.appendLine(`Claude Code files updated: ${changed.join(", ")}`);
    } catch (error) {
      output.appendLine(`Could not update the Claude Code files: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // Tests and the Extension Development Host must never rewrite the user's real Claude Code files with their own paths.
  if (context.extensionMode !== vscode.ExtensionMode.Production) return;

  try {
    const changed = updateCopilotHook(context, asksAboutWrites);
    if (changed.length > 0) output.appendLine(`Copilot files updated: ${changed.join(", ")}`);
  } catch (error) {
    output.appendLine(`Could not update the Copilot hook: ${error instanceof Error ? error.message : String(error)}`);
  }

  const state = context.globalState.get<string>(STATE_KEY);
  let setUp = state === "done";
  if (!setUp && state !== "never") {
    try {
      setUp = hasMcpServer(readOrNull(claudeJsonPath()));
    } catch {
      setUp = false;
    }
  }
  if (setUp) {
    if (state !== "done") void context.globalState.update(STATE_KEY, "done");
    refresh();
  }
  else if (state !== "never" && claudeCodePresent()) {
    void vscode.window
      .showInformationMessage(
        "Claude Code is installed. Set it up to use the BML tools, rules and agent? This adds the argano-bml MCP server to ~/.claude.json and writes a skill and an agent under ~/.claude. Nothing is written to your workspace.",
        "Set Up",
        "Not Now",
        "Never",
      )
      .then(async (choice) => {
        if (choice === "Set Up") await setupClaudeCodeCommand(context, output, asksAboutWrites);
        else if (choice === "Never") await context.globalState.update(STATE_KEY, "never");
      });
  }

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (context.globalState.get<string>(STATE_KEY) === "done" && (e.affectsConfiguration("argano.bml.ai.includePromptComment") || e.affectsConfiguration("argano.bml.ai.maxValidateRetries") || e.affectsConfiguration("argano.bml.ai.claudeBlockCustomerCode") || e.affectsConfiguration("argano.bml.authorName") || e.affectsConfiguration("argano.bml.ai.inlineCommentEveryLines") || e.affectsConfiguration("argano.bml.ai.debugPrints"))) refresh();
    }),
  );
}
