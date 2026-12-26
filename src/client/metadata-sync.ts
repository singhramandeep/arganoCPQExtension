// Keeps a script's `-meta.json` in step with its code on save, and lets server actions wait for that,
// so CPQ never gets new code with old metadata.

import * as vscode from "vscode";
import { syncMetaText } from "../shared/meta-actions.ts";
import { normalizePath } from "../shared/pathing.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { loadKnownCommerceAttributes } from "./meta-context.ts";
import { editableTargetOf } from "./workspace-target.ts";

/** The sync that is still running for a script, by normalized path: callers have `c:\\x` or `c:/x` for the same file. */
const running = new Map<string, Promise<void>>();

export function syncEnabled(): boolean {
  return vscode.workspace.getConfiguration("argano.bml").get<boolean>("syncMetadataOnSave", true);
}

/** Runs a metadata update after the one before it for the same script. */
export function trackMetadataSync(codePath: string, sync: () => Promise<void>): Promise<void> {
  const key = normalizePath(codePath);
  const previous = running.get(key)?.catch(() => undefined) ?? Promise.resolve();
  const next = previous.then(sync).finally(() => {
    if (running.get(key) === next) running.delete(key);
  });
  running.set(key, next);
  return next;
}

/** Resolves when no metadata update is running for the script. Never rejects: a failed sync must not block a server action. */
export async function metadataSynced(codePath: string): Promise<void> {
  // Another save can start a new sync while this waits.
  const key = normalizePath(codePath);
  for (let sync = running.get(key); sync !== undefined; sync = running.get(key)) await sync.catch(() => undefined);
}

/**
 * Gives the function that returns metadata text as a save of `source` would leave it (the same text when nothing changes
 * or the sync is turned off). The attributes are loaded first, so the metadata can be read and replaced without a wait
 * in between that could lose an edit made in the Metadata panel.
 */
export async function loadMetaSync(codePath: string, output: vscode.OutputChannel): Promise<(metaText: string, source: string) => string> {
  const target = isBmlPath(codePath) && syncEnabled() ? editableTargetOf(codePath) : null;
  if (target === null) return (metaText) => metaText;
  const knownAttributes = await loadKnownCommerceAttributes(codePath, target.process, output);
  return (metaText, source) => syncMetaText(metaText, source, knownAttributes) ?? metaText;
}
