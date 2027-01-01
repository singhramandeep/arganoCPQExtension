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

export const groupBeingWritten = (path: string): LineGroup | null => groups.get(keyOf(path)) ?? null;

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

export const scriptCreated = (path: string): void => void quietly(() => sink?.created(path));
export const scriptDeleted = (path: string): void => void quietly(() => sink?.deleted(path));
