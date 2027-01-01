// The scripts that Claude Code and Copilot write: whether they may, one generation for each request of the user, and the
// lines. The hook program (src/mcp/assistant-write-hook.ts) asks before and after each tool.

import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { refusalForAssistant, type AccessRefusal } from "../shared/access.ts";
import { parseAssistantWrite, type AssistantWrite } from "../shared/assistant-writes.ts";
import { countsOf } from "../shared/line-origin.ts";
import { AccessRefusedError, accessRefusal } from "./access-gate.ts";
import { noteAssistant, noteRefused, runAction, siteOfArgument, siteOfScope } from "./action-scope.ts";
import { Generation } from "./generations.ts";
import { assistantWriting } from "./script-writes.ts";

/** An assistant that does not number its requests: a pause this long means that the user asked something new. */
const PAUSE_MS = 10 * 60_000;
/** A tool that was refused by the user or failed never says so. Below the hour in which the service takes a generation back. */
const LOST_MS = 30 * 60_000;
const MAX_REQUESTS = 200;

interface Request {
  generation: Generation;
  lastAt: number;
}

const requests = new Map<string, Request>();
/** Writes that began, by tool use. */
const open = new Map<string, (isDone: boolean) => void>();

function requestOf({ assistant, request, session }: AssistantWrite, url: string | undefined): Request {
  const key = `${assistant} ${request ?? session}`;
  const known = requests.get(key);
  const now = Date.now();
  if (known !== undefined && (request !== null || now - known.lastAt < PAUSE_MS)) {
    known.lastAt = now;
    return known;
  }
  const made: Request = { generation: new Generation({ needs: ["aiWritesBml"], url }), lastAt: now };
  requests.delete(key);
  requests.set(key, made);
  if (requests.size > MAX_REQUESTS) requests.delete(requests.keys().next().value ?? "");
  return made;
}

/** The text that the editor shows, or that of the file. */
function textAt(path: string): string {
  const document = vscode.workspace.textDocuments.find(({ uri }) => uri.scheme === "file" && uri.fsPath.toLowerCase() === path.toLowerCase());
  if (document?.isDirty === true) return document.getText();
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

const keyOf = ({ assistant, session, use }: AssistantWrite): string => `${assistant} ${session} ${use}`;

async function before(write: AssistantWrite): Promise<AccessRefusal | null> {
  const [path, ...others] = write.paths;
  const isCounted = requests.get(`${write.assistant} ${write.request ?? write.session}`)?.generation.isTaken === true;
  let begun: Request | undefined;
  const start = async (): Promise<AccessRefusal | null> => {
    // One patch can change scripts of several environments. The first one is the action; its limit counts for all.
    for (const other of others) {
      const refusal = accessRefusal({ needs: ["aiWritesBml"], isCounted: true, url: siteOfArgument(other) });
      if (refusal === null) continue;
      noteRefused(refusal.reason);
      return refusal;
    }
    const request = requestOf(write, siteOfScope());
    try {
      await request.generation.begin();
    } catch (error) {
      if (!(error instanceof AccessRefusedError)) throw error;
      noteRefused(error.refusal.reason);
      return error.refusal;
    }
    begun = request;
    return null;
  };
  const refusal = await runAction("assistantWrite", start, { args: [path], isCounted, refused: async (reason) => reason });
  if (refusal !== null && refusal !== undefined) return refusal;
  // All scripts as one text, so that the lines of a script that moves are not new.
  const allText = (): string => write.paths.map(textAt).filter((text) => text !== "").join("\n");
  const textBefore = allText();
  const done = write.paths.map((script) => assistantWriting(script, write.assistant === "copilot"));
  open.get(keyOf(write))?.(false);
  const timer = setTimeout(() => open.get(keyOf(write))?.(false), LOST_MS);
  timer.unref();
  open.set(keyOf(write), (isDone) => {
    clearTimeout(timer);
    open.delete(keyOf(write));
    done.forEach((end) => end(isDone));
    const isFirst = begun?.generation.end(isDone) === true;
    if (isDone) noteAssistant(write.assistant, isFirst ? 1 : 0, countsOf(textBefore, allText(), "ai").ai.added);
  });
  return null;
}

/** The answer for the hook program. */
export async function assistantWrite(body: unknown): Promise<{ refusal: string | null }> {
  const write = parseAssistantWrite(body);
  if (write === null) return { refusal: null };
  if (write.stage === "after") {
    open.get(keyOf(write))?.(true);
    return { refusal: null };
  }
  const refusal = await before(write);
  return { refusal: refusal === null ? null : refusalForAssistant(refusal) };
}

/** What still runs when the window closes counts as done: nobody will say how it ended. */
export function endAssistantWrites(): void {
  for (const end of [...open.values()]) end(true);
}
