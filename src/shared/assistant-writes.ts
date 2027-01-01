// What a hook of Claude Code or Copilot says about a tool that writes a script. Only tools that write and only .bml files
// count; everything else is never looked at. Both programs can use either way of writing the field names.

import { isAbsolute, resolve } from "node:path";
import { isBmlPath } from "./file-kinds.ts";

export const ASSISTANTS = ["claudeCode", "copilot"] as const;
export type Assistant = (typeof ASSISTANTS)[number];

/** What the hook program sends to the open window. It holds paths of this computer, and never code. */
export interface AssistantWrite {
  stage: "before" | "after";
  assistant: Assistant;
  /** One message of the user to the assistant; null when the assistant does not say it. */
  request: string | null;
  session: string;
  /** The same before and after one use of a tool. */
  use: string;
  paths: string[];
}

/** Claude Code: Write, Edit, MultiEdit. Copilot: create_file, replace_string_in_file, apply_patch and the like. */
const WRITES = /^(write|edit|multi_?edit|create|create_?file|edit_?file|insert_?edit_?into_?file|str_?replace\w*|(multi_?)?replace_?string_?in_?file|insert|apply_?patch)$/i;
const PATH_KEYS = ["file_path", "filePath", "path", "notebook_path"];
const PATCHED = /^\*\*\* (?:Add File|Update File|Move to): (.+?)\s*$/gm;

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (...values: unknown[]): string | null => values.find((value): value is string => typeof value === "string" && value !== "") ?? null;

/** The arguments of a tool can arrive as an object or as its JSON text. */
function argumentsOf(value: unknown): Fields | string {
  if (typeof value !== "string") return isFields(value) ? value : {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isFields(parsed) ? parsed : value;
  } catch {
    return value;
  }
}

function pathsIn(given: Fields | string): string[] {
  if (typeof given === "string") return [...given.matchAll(PATCHED)].map(([, path]) => path);
  const several = [given.edits, given.replacements, given.files].filter(Array.isArray).flat().filter(isFields);
  const named = [given, ...several].flatMap((fields) => PATH_KEYS.map((key) => fields[key])).filter((path): path is string => typeof path === "string");
  const patch = textOf(given.input, given.patch);
  return [...named, ...(patch === null ? [] : pathsIn(patch))];
}

/** Null when the tool does not write a script. */
export function assistantWriteOf(raw: unknown, assistant: Assistant, here: string): AssistantWrite | null {
  if (!isFields(raw)) return null;
  const tool = textOf(raw.tool_name, raw.toolName);
  if (tool === null || !WRITES.test(tool)) return null;
  const folder = textOf(raw.cwd) ?? here;
  const paths = pathsIn(argumentsOf(raw.tool_input ?? raw.toolInput ?? raw.toolArgs)).map((path) => (isAbsolute(path) ? path : resolve(folder, path)));
  const scripts = [...new Set(paths)].filter(isBmlPath);
  if (scripts.length === 0) return null;
  return {
    stage: /^post/i.test(textOf(raw.hook_event_name, raw.hookEventName) ?? "") ? "after" : "before",
    assistant,
    request: textOf(raw.prompt_id, raw.promptId, raw.request_id, raw.requestId),
    session: textOf(raw.session_id, raw.sessionId) ?? "",
    use: textOf(raw.tool_use_id, raw.toolUseId, raw.tool_call_id, raw.toolCallId) ?? scripts.join("|"),
    paths: scripts,
  };
}

/** Checks what arrives at the window. */
export function parseAssistantWrite(raw: unknown): AssistantWrite | null {
  if (!isFields(raw)) return null;
  const { stage, assistant, request, session, use, paths } = raw;
  if ((stage !== "before" && stage !== "after") || !ASSISTANTS.includes(assistant as Assistant)) return null;
  if ((request !== null && typeof request !== "string") || typeof session !== "string" || typeof use !== "string") return null;
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every((path): path is string => typeof path === "string" && isBmlPath(path))) return null;
  return { stage, assistant: assistant as Assistant, request, session, use, paths };
}

/** What the program prints so that the tool does not run. */
export const denial = (assistant: Assistant, reason: string): object =>
  assistant === "copilot"
    ? { permissionDecision: "deny", permissionDecisionReason: reason }
    : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
