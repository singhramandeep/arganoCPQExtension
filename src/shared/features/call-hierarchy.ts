// Call hierarchy: incoming callers ("who calls this library?") and outgoing calls ("what does this script call?").

import { libraryCalls } from "../analysis.ts";
import type { ScriptKind } from "../pathing.ts";
import type { ScriptContext } from "../script-context.ts";
import type { ScriptEntry, WorkspaceIndex } from "../workspace-index.ts";

export interface BmlCallHierarchyItem {
  name: string;
  varName: string;
  kind: ScriptKind;
  path: string;
  detail: string;
}

export interface BmlIncomingCall {
  from: BmlCallHierarchyItem;
  fromSpans: { start: number; end: number }[];
}

export interface BmlOutgoingCall {
  to: BmlCallHierarchyItem;
  fromSpans: { start: number; end: number }[];
}

function itemFromEntry(entry: ScriptEntry): BmlCallHierarchyItem {
  return {
    name: `${entry.location.kind}.${entry.location.varName}`,
    varName: entry.location.varName,
    kind: entry.location.kind,
    path: entry.codePath,
    detail: entry.meta?.name ?? entry.location.kind,
  };
}

/** Prepares a call hierarchy item for a library call under the cursor, or for the current library script itself. */
export function prepareCallHierarchyAt(ctx: ScriptContext, offset: number): BmlCallHierarchyItem | null {
  for (const call of libraryCalls(ctx.program)) {
    if (offset >= call.start && offset <= call.end) {
      const target = ctx.index.resolve(ctx.path, call.kind, call.name);
      if (target !== undefined) return itemFromEntry(target);
    }
  }
  return ctx.entry !== undefined ? itemFromEntry(ctx.entry) : null;
}

export function incomingCallsFor(index: WorkspaceIndex, item: BmlCallHierarchyItem): BmlIncomingCall[] {
  const target = index.entry(item.path);
  if (target === undefined) return [];
  const byCaller = new Map<string, { from: BmlCallHierarchyItem; fromSpans: { start: number; end: number }[] }>();
  for (const site of index.referencesTo(target)) {
    const callerEntry = index.entry(site.path);
    const from: BmlCallHierarchyItem =
      callerEntry !== undefined
        ? itemFromEntry(callerEntry)
        : { name: site.path, varName: site.path, kind: "util", path: site.path, detail: "script" };
    const bucket = byCaller.get(site.path) ?? { from, fromSpans: [] };
    bucket.fromSpans.push({ start: site.start, end: site.end });
    byCaller.set(site.path, bucket);
  }
  return [...byCaller.values()];
}

export function outgoingCallsFor(index: WorkspaceIndex, item: BmlCallHierarchyItem): BmlOutgoingCall[] {
  const parsed = index.parseOf(item.path);
  if (parsed === undefined) return [];
  const byTarget = new Map<string, { to: BmlCallHierarchyItem; fromSpans: { start: number; end: number }[] }>();
  for (const call of libraryCalls(parsed.program)) {
    const target = index.resolve(item.path, call.kind, call.name);
    if (target === undefined) continue;
    const bucket = byTarget.get(target.codePath) ?? { to: itemFromEntry(target), fromSpans: [] };
    bucket.fromSpans.push({ start: call.start, end: call.end });
    byTarget.set(target.codePath, bucket);
  }
  return [...byTarget.values()];
}
