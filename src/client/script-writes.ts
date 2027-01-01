// The extension says here what it does to a script itself, so that a download or an answer of AI is not taken for typing.
// Without a recorder nothing happens, and the recorder can never stop a change.

import type { LineGroup } from "../shared/line-origin.ts";

export interface ScriptWriteSink {
  /** Called before the change; what it gives back is called after a change that succeeded. */
  writing(path: string, group: LineGroup): () => void;
  created(path: string): void;
  deleted(path: string): void;
}

let sink: ScriptWriteSink | undefined;

/** Null stops it. */
export function recordScriptsWith(next: ScriptWriteSink | null): void {
  sink = next ?? undefined;
}

/** What the extension changes now, by path. */
const groups = new Map<string, LineGroup>();
const keyOf = (path: string): string => path.replaceAll("\\", "/").toLowerCase();

/** A tool of an assistant is writing these scripts. An assistant outside VS Code changes the file, which then arrives as text without unsaved changes. */
const assisted = new Map<string, { until: number; isInEditor: boolean }>();
/** The user can be asked first whether the tool may run. */
const ASSISTANT_MS = 10 * 60_000;
/** VS Code notices a changed file a moment later. */
const NOTICE_MS = 10_000;

export function groupBeingWritten(path: string, isDirty: boolean): LineGroup | null {
  const key = keyOf(path);
  const own = groups.get(key);
  if (own !== undefined) return own;
  const assistant = assisted.get(key);
  return assistant !== undefined && Date.now() < assistant.until && (assistant.isInEditor || !isDirty) ? "ai" : null;
}

function quietly<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

/** Runs a change of the extension to one script. Inside another one for the same script, the outer one decides. */
export async function writesAs<T>(path: string, group: LineGroup, run: () => Promise<T>): Promise<T> {
  const key = keyOf(path);
  if (sink === undefined || groups.has(key) || !/\.bml$/i.test(path)) return run();
  const written = quietly(() => sink?.writing(path, group));
  groups.set(key, group);
  try {
    const answer = await run();
    quietly(() => written?.());
    return answer;
  } finally {
    groups.delete(key);
  }
}

/** An assistant begins to write a script; what it gives back says whether it did. `isInEditor` is for one that changes the text in VS Code. */
export function assistantWriting(path: string, isInEditor: boolean): (isDone: boolean) => void {
  const key = keyOf(path);
  const written = quietly(() => sink?.writing(path, "ai"));
  assisted.set(key, { until: Date.now() + ASSISTANT_MS, isInEditor });
  return (isDone) => {
    if (!isDone) return void assisted.delete(key);
    assisted.set(key, { until: Date.now() + NOTICE_MS, isInEditor });
    quietly(() => written?.());
  };
}

export const scriptCreated = (path: string): void => void quietly(() => sink?.created(path));
export const scriptDeleted = (path: string): void => void quietly(() => sink?.deleted(path));
