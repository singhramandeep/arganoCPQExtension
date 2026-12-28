// The MCP side of the BML tools for Claude Code and other MCP clients (CAPABILITIES.md A1).
// Pure: no vscode, no I/O. The stdio program (src/mcp/stdio.ts) speaks this protocol; the running extension does the work
// through a local bridge (src/client/mcp-bridge.ts). Tool names, descriptions and input schemas come from package.json
// `languageModelTools`, so Copilot and MCP clients always see the same tools.

import { isAbsolute, resolve } from "node:path";

export const MCP_SERVER_NAME = "argano-bml";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface ManifestTool {
  name?: unknown;
  modelDescription?: unknown;
  displayName?: unknown;
  inputSchema?: unknown;
}

/** The MCP tool list from the extension's package.json. */
export function toolsFromManifest(manifest: unknown): McpTool[] {
  const list = (manifest as { contributes?: { languageModelTools?: ManifestTool[] } })?.contributes?.languageModelTools;
  if (!Array.isArray(list)) return [];
  return list
    .filter((t) => typeof t.name === "string" && t.name.startsWith("argano_bml_"))
    .map((t) => ({
      name: t.name as string,
      description: String(t.modelDescription ?? t.displayName ?? ""),
      inputSchema: (t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} }) as Record<string, unknown>,
    }));
}

/** The full MCP name Claude Code gives a tool from this server. */
export function claudeToolName(tool: string): string {
  return `mcp__${MCP_SERVER_NAME}__${tool}`;
}

type Json = Record<string, unknown>;
export type ToolCaller = (name: string, input: Json) => Promise<string>;

const error = (id: unknown, code: number, message: string): Json => ({ jsonrpc: "2.0", id, error: { code, message } });

/** Answers one JSON-RPC message. Returns null for notifications (no reply). */
export async function handleMcpMessage(message: unknown, tools: readonly McpTool[], call: ToolCaller, version: string): Promise<Json | null> {
  if (message === null || typeof message !== "object" || Array.isArray(message)) return error(null, -32600, "Invalid request");
  const { id, method, params } = message as { id?: unknown; method?: unknown; params?: Json };
  if (typeof method !== "string") return id === undefined ? null : error(id, -32600, "Invalid request");
  if (id === undefined) return null; // notifications/initialized and other notifications
  switch (method) {
    case "initialize": {
      const asked = params?.protocolVersion;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: typeof asked === "string" ? asked : "2025-06-18",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: MCP_SERVER_NAME, version },
          instructions:
            "Oracle CPQ BML tools from the Oracle CPQ BML Workbench extension. Use them for .bml work: find metadata, attribute and data table names, existing libraries and BML functions, and validate on the non-production CPQ server.",
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools } };
    case "tools/call": {
      const name = params?.name;
      if (typeof name !== "string" || !tools.some((t) => t.name === name)) return error(id, -32602, `Unknown tool: ${String(name)}`);
      const args = params?.arguments && typeof params.arguments === "object" ? (params.arguments as Json) : {};
      try {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: await call(name, args) }] } };
      } catch (e) {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `The tool failed: ${e instanceof Error ? e.message : String(e)}` }], isError: true } };
      }
    }
    default:
      return error(id, -32601, `Method not found: ${method}`);
  }
}

/** One running VS Code window that can run the tools. */
export interface BridgeInfo {
  pid: number;
  port: number;
  token: string;
  folders: string[];
}

const norm = (p: string): string => resolve(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const inside = (path: string, folder: string): boolean => {
  const p = norm(path);
  const f = norm(folder);
  return p === f || p.startsWith(`${f}/`);
};

/** Makes a relative filePath absolute against the folder Claude Code runs in. */
export function absoluteFilePath(input: Json, cwd: string): Json {
  const filePath = input.filePath;
  if (typeof filePath !== "string" || filePath.trim() === "" || isAbsolute(filePath)) return input;
  return { ...input, filePath: resolve(cwd, filePath) };
}

/** Picks the VS Code window whose workspace holds the file, else the one holding cwd, else the only one. */
export function chooseBridge(bridges: readonly BridgeInfo[], cwd: string, filePath?: string): BridgeInfo | string {
  if (bridges.length === 0) return "VS Code with the Oracle CPQ BML Workbench extension is not running. Open the CPQ workspace in VS Code, then try again.";
  for (const path of [filePath, cwd]) {
    if (typeof path !== "string" || path === "") continue;
    const hit = bridges.find((b) => b.folders.some((f) => inside(path, f)));
    if (hit) return hit;
  }
  if (bridges.length === 1) return bridges[0];
  return `Several VS Code windows run the Oracle CPQ BML Workbench extension and none has ${cwd} open. Open this folder in VS Code, or pass filePath.`;
}
