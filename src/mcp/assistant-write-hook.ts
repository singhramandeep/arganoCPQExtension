// The hook that Claude Code and Copilot run before and after a tool (dist/assistant-write-hook.cjs). It asks the open window
// whether the assistant may write a script. Any problem here means allow: a broken hook must never stop the work.
// Arguments: claudeCode or copilot, and the version of the extension.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { AccessFolder } from "../client/access-folder.ts";
import { actionEvent } from "../shared/activity.ts";
import { EventQueue } from "../shared/event-queue.ts";
import { refusalForAssistant, refusalOf } from "../shared/access.ts";
import { ASSISTANTS, assistantWriteOf, denial, type Assistant, type AssistantWrite } from "../shared/assistant-writes.ts";
import { chooseBridge } from "../shared/mcp-protocol.ts";
import { bridges, post } from "./bridge-client.ts";

/** Below the limit of 15 seconds in the settings of the assistant. */
const ANSWER_MS = 9_000;

const accessFolder = (): AccessFolder => new AccessFolder(join(homedir(), ".argano-bml"));

/** Our own mistake: the write goes on, and the next window that opens sends this to the service. */
function countProblem(version: string): void {
  const folder = accessFolder();
  const now = Date.now();
  if (folder.access(now).access === null) return;
  const queue = new EventQueue();
  queue.add(actionEvent({ action: "assistantWrite", startedAt: now, endedAt: now, result: "failed", reason: "other", place: null, script: null }, { version, editor: "other" }));
  folder.leaveBehind(queue.toText());
}

/** The reason, or null when it is allowed. Without a window the access that arrived last decides. */
async function refusalFor(write: AssistantWrite, version: string): Promise<string | null> {
  let hasWindow = false;
  try {
    const bridge = chooseBridge(bridges(), process.cwd(), write.paths[0]);
    hasWindow = typeof bridge !== "string";
    if (typeof bridge !== "string") {
      const { refusal } = JSON.parse(await post(bridge, "/assistant-write", JSON.stringify(write), ANSWER_MS)) as { refusal?: unknown };
      return typeof refusal === "string" ? refusal : null;
    }
  } catch {
    // No answer: the saved access decides.
  }
  if (write.stage === "after") return null;
  const now = Date.now();
  // A window that is there but gave no answer can have counted this request already, so its limit does not stop it here.
  const refusal = refusalOf({ ...accessFolder().access(now), version, now }, { needs: ["aiWritesBml"], site: null, isCounted: hasWindow });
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
  .catch(() => countProblem(process.argv[3] ?? "0.0.0"))
  .catch(() => undefined)
  .finally(() => {
    process.exitCode = 0;
  });
