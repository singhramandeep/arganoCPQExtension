// What a download does with one script. It compares three versions: the one fetched before, the one on this computer and the
// one CPQ has now. This module alone decides it (ADR 0014); any doubt is a conflict, never a replacement.

import { sameText } from "./latest-library.ts";
import type { LibraryText } from "./latest-library.ts";

/**
 * same: both have the same script. update: only CPQ changed it. keep: only the user changed it.
 * conflict: both changed it, or it is not known what the user changed.
 */
export type UpdateDecision = "same" | "update" | "keep" | "conflict";

export interface ThreeVersions {
  /** Null when no version was stored, for example by a version of the extension before 0.1.116. */
  fetched: LibraryText | null;
  local: LibraryText;
  cpq: LibraryText;
  /** The fingerprint says that the local script is what CPQ was known to have. Used only without a fetched version. */
  isKnownUnchanged: boolean;
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, sorted(inner)]));
}

/** CPQ can write a Meta file with other spaces or another order of fields than the one that was sent. That is no change. */
export function sameMeta(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  if (sameText(a, b)) return true;
  try {
    return JSON.stringify(sorted(JSON.parse(a))) === JSON.stringify(sorted(JSON.parse(b)));
  } catch {
    return false;
  }
}

/** Blank space at the end of the code does not count: it changes nothing, and not every way to CPQ keeps it. */
export const sameScript = (a: LibraryText, b: LibraryText): boolean => sameText(a.bml.trimEnd(), b.bml.trimEnd()) && sameMeta(a.meta, b.meta);

/** A download without a Meta file says nothing about it, so the other one stays. */
export const withMetaOf = (cpq: LibraryText, other: LibraryText): LibraryText => ({ bml: cpq.bml, meta: cpq.meta ?? other.meta });

/** Whether CPQ has exactly this version. An answer without a Meta file says nothing about it. */
export const isOnCpq = (cpq: LibraryText, version: LibraryText): boolean => sameScript(withMetaOf(cpq, version), version);

/** Whether the user's script is still the version last fetched. */
export const isUnchanged = (local: LibraryText, fetched: LibraryText): boolean => sameScript(local, withMetaOf(fetched, local));

export function updateDecision({ fetched, local, cpq, isKnownUnchanged }: ThreeVersions): UpdateDecision {
  if (sameScript(local, withMetaOf(cpq, local))) return "same";
  if (fetched === null) return isKnownUnchanged ? "update" : "conflict";
  if (sameScript(local, fetched)) return "update";
  return sameScript(withMetaOf(cpq, fetched), fetched) ? "keep" : "conflict";
}
