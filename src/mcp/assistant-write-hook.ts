// The hook that Claude Code and Copilot run before and after a tool (dist/assistant-write-hook.cjs). It asks the open window
// whether the assistant may write a script. Any problem here means allow: a broken hook must never stop the work.
// Arguments: claudeCode or copilot, and the version of the extension.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { AccessFolder } from "../client/access-folder.ts";
import { refusalForAssistant, refusalOf } from "../shared/access.ts";
import { ASSISTANTS, assistantWriteOf, denial, type Assistant, type AssistantWrite } from "../shared/assistant-writes.ts";
import { chooseBridge } from "../shared/mcp-protocol.ts";
import { bridges, post } from "./bridge-client.ts";

/** Below the limit of 15 seconds in the settings of the assistant. */
const ANSWER_MS = 9_000;

/** The reason, or null when it is allowed. Without a window the access that arrived last decides. */
async function refusalFor(write: AssistantWrite, version: string): Promise<string | null> {
  try {
    const bridge = chooseBridge(bridges(), process.cwd(), write.paths[0]);
    if (typeof bridge !== "string") {
      const { refusal } = JSON.parse(await post(bridge, "/assistant-write", JSON.stringify(write), ANSWER_MS)) as { refusal?: unknown };
      return typeof refusal === "string" ? refusal : null;
    }
  } catch {
    // No answer: the saved access decides.
  }
  if (write.stage === "after") return null;
  const now = Date.now();
  const refusal = refusalOf({ ...new AccessFolder(join(homedir(), ".argano-bml")).access(now), version, now }, { needs: ["aiWritesBml"], site: null });
  return refusal === null ? null : refusalForAssistant(refusal);
}

async function main(): Promise<void> {
  const [assistant, version = "0.0.0"] = process.argv.slice(2) as [Assistant, string];
  if (!ASSISTANTS.includes(assistant)) return;
  const write = assistantWriteOf(JSON.parse(readFileSync(0, "utf8")), assistant, process.cwd());
  const refusal = write === null ? null : await refusalFor(write, version);
  if (refusal !== null) process.stdout.write(JSON.stringify(denial(assistant, refusal)));
}

main()
  .catch(() => undefined)
  .finally(() => {
    process.exitCode = 0;
  });
