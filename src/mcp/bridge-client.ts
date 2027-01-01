// Finds the windows of VS Code that run the extension, and asks one of them through its local bridge (src/client/mcp-bridge.ts).

import { readFileSync, readdirSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BridgeInfo } from "../shared/mcp-protocol.ts";

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function bridges(): BridgeInfo[] {
  const bridgeDir = join(homedir(), ".argano-bml", "bridges");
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

export function post(bridge: BridgeInfo, path: "/call" | "/assistant-write", body: string, timeoutMs: number): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const req = request(
      { host: "127.0.0.1", port: bridge.port, path, method: "POST", timeout: timeoutMs, headers: { "content-type": "application/json", authorization: `Bearer ${bridge.token}` } },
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
