// Claude Code as a one-shot text model, for AI library summaries when VS Code has no language model (no Copilot).
// Runs `claude -p` with every tool and MCP server switched off, in the temp folder, with the prompt on stdin:
// it can only read what it is sent and reply with text. No vscode import: tested in Node.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CLAUDE_CLI_MODEL_ID = "claude-code-cli";

/** Arguments for a one-shot, tool-less, MCP-less request on a small fast model. */
export function claudeCliArgs(model = "haiku"): string[] {
  return ["-p", "--model", model, "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--output-format", "text"];
}

/** Where to look for the CLI: the binary inside the Claude Code extension, then the standard user install. */
export function claudeCliCandidates(claudeExtensionPath: string | undefined, home: string, windows: boolean): string[] {
  const exe = windows ? "claude.exe" : "claude";
  const list: string[] = [];
  if (claudeExtensionPath !== undefined) list.push(join(claudeExtensionPath, "resources", "native-binary", exe));
  list.push(join(home, ".local", "bin", exe));
  if (!windows) list.push("/usr/local/bin/claude", "/opt/homebrew/bin/claude");
  return list;
}

export function findClaudeCli(candidates: readonly string[]): string | undefined {
  return candidates.find((path) => existsSync(path));
}

/**
 * Sends `prompt` on stdin and returns stdout. Rejects on a non-zero exit, a timeout or `signal` abort.
 * `command` and `prefixArgs` exist so tests can run a fake CLI.
 */
export function runClaudePrompt(command: string, prompt: string, options: { signal?: AbortSignal; timeoutMs?: number; prefixArgs?: string[]; args?: string[] } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...(options.prefixArgs ?? []), ...(options.args ?? claudeCliArgs())], {
      cwd: tmpdir(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      signal: options.signal,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 120_000);
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8").trim());
      else reject(new Error(`claude exited with ${code ?? "a signal"}: ${Buffer.concat(err).toString("utf8").trim().slice(-300)}`));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(prompt);
  });
}
