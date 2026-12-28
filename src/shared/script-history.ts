// The versions of a script that are stored on this computer, as one list for the Versions tab: newest first.

import { countLines } from "./script-size.ts";
import { diffCounts, diffLines } from "./line-diff.ts";
import type { DiffCounts } from "./line-diff.ts";

/** `fetched`: the last download. `replaced`: what CPQ had before a Save or Deploy. `mine`: the user's own, before something replaced it. */
export type VersionOrigin = "fetched" | "replaced" | "mine";

export const ORIGIN_WORDS: Record<VersionOrigin, { title: string; about: string }> = {
  fetched: { title: "Last fetched from CPQ", about: "What CPQ had at that time." },
  replaced: { title: "CPQ before your Save", about: "What CPQ had until your Save or Deploy replaced it." },
  mine: { title: "Your version", about: "What you had until a restore, a revert or CPQ's version replaced it." },
};

interface VersionText {
  /** ISO time. */
  at: string;
  bml: string;
  meta: string | null;
}

export interface HistoryVersion extends VersionText {
  /** The same as long as the version is stored. */
  id: string;
  origin: VersionOrigin;
}

export function scriptHistory(stored: { fetched: VersionText | null; replaced: readonly VersionText[]; mine: readonly VersionText[] }): HistoryVersion[] {
  const of = (origin: VersionOrigin, versions: readonly VersionText[]): HistoryVersion[] =>
    versions.map(({ at, bml, meta }, i) => ({ id: `${origin}:${at}${versions.findIndex((v) => v.at === at) === i ? "" : `:${i}`}`, origin, at, bml, meta }));
  return [...of("fetched", stored.fetched === null ? [] : [stored.fetched]), ...of("replaced", stored.replaced), ...of("mine", stored.mine)].sort((a, b) => b.at.localeCompare(a.at));
}

export interface HistoryRow extends HistoryVersion {
  lines: number;
  /** What the file has now, compared with this version. */
  change: DiffCounts;
  /** Only the Meta file can differ when the code has no change. */
  metaDiffers: boolean;
}

export function historyRow(version: HistoryVersion, current: { bml: string; meta: string | null }): HistoryRow {
  const text = (meta: string | null): string => (meta ?? "").replace(/\r\n/g, "\n").trimEnd();
  return {
    ...version,
    lines: countLines(version.bml).total,
    change: diffCounts(diffLines(version.bml, current.bml)),
    metaDiffers: version.meta !== null && text(version.meta) !== text(current.meta),
  };
}

export function changeText({ added, removed }: DiffCounts): string {
  return added === 0 && removed === 0 ? "Same code" : `+${added} -${removed}`;
}
