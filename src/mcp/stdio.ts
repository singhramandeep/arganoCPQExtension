// The MCP server Claude Code starts (dist/mcp.cjs, run by VS Code's runtime with ELECTRON_RUN_AS_NODE=1).
// It speaks MCP over stdio and forwards each tool call to the VS Code window that has the workspace open,
// through that window's local bridge (src/client/mcp-bridge.ts). The extension does the work, so validation can use
// the password in VS Code's secret storage and never leaves this machine except to the CPQ server it validates on.

import { readFileSync, readdirSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { absoluteFilePath, chooseBridge, handleMcpMessage, toolsFromManifest } from "../shared/mcp-protocol.ts";
import type { BridgeInfo } from "../shared/mcp-protocol.ts";

const manifest = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version?: string };
const tools = toolsFromManifest(manifest);
const bridgeDir = join(homedir(), ".argano-bml", "bridges");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function bridges(): BridgeInfo[] {
  let names: string[] = [];
  try {
    names = readdirSync(bridgeDir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const found: BridgeInfo[] = [];
  for (const name of names) {
    try {
      const b = JSON.parse(readFileSync(join(bridgeDir, name), "utf8")) as BridgeInfo;
      if (typeof b.port === "number" && typeof b.token === "string" && Array.isArray(b.folders) && alive(b.pid)) found.push(b);
    } catch {
      // a half-written or stale file: skip it
    }
  }
  return found;
}

function post(bridge: BridgeInfo, body: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const req = request(
      { host: "127.0.0.1", port: bridge.port, path: "/call", method: "POST", timeout: 11 * 60_000, headers: { "content-type": "application/json", authorization: `Bearer ${bridge.token}` } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode === 200) resolvePromise(text);
          else reject(new Error(`VS Code answered ${res.statusCode}: ${text.slice(0, 500)}`));
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("VS Code did not answer in time")));
    req.on("error", reject);
    req.end(body);
  });
}

async function callTool(name: string, input: Record<string, unknown>): Promise<string> {
  const args = absoluteFilePath(input, process.cwd());
  const bridge = chooseBridge(bridges(), process.cwd(), typeof args.filePath === "string" ? args.filePath : undefined);
  if (typeof bridge === "string") return bridge;
  return post(bridge, JSON.stringify({ name, input: args }));
}

const send = (message: unknown): void => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  void handleMcpMessage(message, tools, callTool, manifest.version ?? "0").then((reply) => {
    if (reply !== null) send(reply);
  });
});
