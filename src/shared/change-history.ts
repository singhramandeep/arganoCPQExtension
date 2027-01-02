// The kept summaries of what changed between two fetches of the users and groups: how many, how long, and how they are stored.
// What a summary holds is decided elsewhere.

const MAX_CHANGES = 10;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export interface DatedChange<Summary> {
  /** ISO time of the fetch that found the changes. */
  date: string;
  summary: Summary;
}

/** Newest first, without those that are too old or too many. */
export function keptChanges<Summary>(changes: readonly DatedChange<Summary>[], now: number): DatedChange<Summary>[] {
  return changes
    .filter(({ date }) => now - Date.parse(date) <= MAX_AGE_MS)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, MAX_CHANGES);
}

export const withChange = <Summary>(changes: readonly DatedChange<Summary>[], change: DatedChange<Summary>, now: number): DatedChange<Summary>[] => keptChanges([change, ...changes], now);

export const formatChangeHistory = (changes: readonly DatedChange<unknown>[]): string => JSON.stringify({ version: 1, changes });

/** Null when the file is damaged or from a newer version. `readSummary` gives null for a summary that it cannot read. */
export function parseChangeHistory<Summary>(text: string, readSummary: (raw: unknown) => Summary | null): DatedChange<Summary>[] | null {
  try {
    const raw = JSON.parse(text) as { version?: unknown; changes?: unknown } | null;
    if (raw?.version !== 1 || !Array.isArray(raw.changes)) return null;
    const changes = (raw.changes as ({ date?: unknown; summary?: unknown } | null)[]).map((entry) => {
      const summary = readSummary(entry?.summary);
      return typeof entry?.date !== "string" || Number.isNaN(Date.parse(entry.date)) || summary === null ? null : { date: entry.date, summary };
    });
    return changes.every((change) => change !== null) ? changes : null;
  } catch {
    return null; // Not JSON. The caller reports a damaged file; the text of the error could quote a name.
  }
}
