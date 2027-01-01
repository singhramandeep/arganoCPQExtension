// The local bridge that lets the MCP server (dist/mcp.cjs, started by Claude Code) run the BML tools in this window.
// It listens on 127.0.0.1 only, on a random port, and needs a random token. Both are in
// ~/.argano-bml/bridges/<pid>.json with the workspace folders, so the MCP server finds the window that has the files open.
// The file is removed when the window closes.

import * as vscode from "vscode";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { refusalForAssistant } from "../shared/access.ts";
import { askAccessForAssistant, messageForAssistant } from "./access-gate.ts";
import { runTool } from "./action-scope.ts";
import { assistantWrite } from "./assistant-writes.ts";

export type ToolHandlers = Record<string, (input: Record<string, unknown>) => Promise<string>>;

const MAX_BODY = 1024 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("Request too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sameToken(given: string | undefined, token: string): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(`Bearer ${token}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function startMcpBridge(context: vscode.ExtensionContext, handlers: ToolHandlers, output: vscode.OutputChannel): void {
  const token = randomBytes(32).toString("hex");
  const dir = join(homedir(), ".argano-bml", "bridges");
  const file = join(dir, `${process.pid}.json`);

  const server = createServer((req, res) => {
    const reply = (status: number, text: string): void => {
      res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
      res.end(text);
    };
    // Browsers send Origin; the MCP server does not. Refusing it blocks web pages from calling the bridge.
    const route = req.url;
    if (req.method !== "POST" || (route !== "/call" && route !== "/assistant-write") || req.headers.origin !== undefined) return reply(404, "Not found");
    if (!sameToken(req.headers.authorization, token)) return reply(401, "Unauthorized");
    readBody(req)
      .then(async (body) => {
        await askAccessForAssistant();
        if (route === "/assistant-write") return reply(200, JSON.stringify(await assistantWrite(JSON.parse(body))));
        const { name, input } = JSON.parse(body) as { name?: unknown; input?: unknown };
        const handler = typeof name === "string" ? handlers[name] : undefined;
        if (handler === undefined) return reply(404, `Unknown tool: ${String(name)}`);
        output.appendLine(`MCP tool call: ${String(name)}`);
        reply(200, await runTool(String(name), () => handler(input && typeof input === "object" ? (input as Record<string, unknown>) : {}), async (refusal) => refusalForAssistant(refusal)));
      })
      .catch((error: unknown) => reply(500, messageForAssistant(error)));
  });

  const writeInfo = (): void => {
    const address = server.address();
    if (address === null || typeof address === "string") return;
    const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify({ pid: process.pid, port: address.port, token, folders }), { encoding: "utf8", mode: 0o600 });
    } catch (error) {
      output.appendLine(`Could not write the MCP bridge file: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  server.on("error", (error) => output.appendLine(`MCP bridge error: ${error.message}`));
  server.listen(0, "127.0.0.1", writeInfo);
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(writeInfo),
    {
      dispose: () => {
        server.close();
        rmSync(file, { force: true });
      },
    },
  );
}
