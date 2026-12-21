// Last successful run of a Manage Environments setup step (stored in extension globalState).

export interface StepRun {
  /** Epoch ms when the step finished successfully. */
  endedAt: number;
  /** Wall time of that successful run, in milliseconds. */
  durationMs: number;
}

export type StepRunMap = Readonly<Record<string, StepRun>>;

export const STEP_RUN_STATE_KEY = "argano.bml.environmentStepRuns";

export function stepRunKey(customer: string, environment: string, step: string): string {
  return `${customer}/${environment}/${step}`;
}

export function parseStepRunMap(raw: unknown): StepRunMap {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, StepRun> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const endedAt = (value as { endedAt?: unknown }).endedAt;
    const durationMs = (value as { durationMs?: unknown }).durationMs;
    if (typeof endedAt !== "number" || !Number.isFinite(endedAt)) continue;
    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) continue;
    out[key] = { endedAt, durationMs };
  }
  return out;
}

export function recordStepRun(map: StepRunMap, key: string, run: StepRun): StepRunMap {
  return { ...map, [key]: run };
}

/** Formats a successful-run duration for the step hint (e.g. `1.2s`, `1m 4s`). */
export function formatDurationMs(ms: number): string {
  if (ms < 60_000) {
    const sec = Math.round(ms / 100) / 10;
    return `${sec.toFixed(1)}s`;
  }
  const totalSec = Math.round(ms / 1000);
  return `${Math.floor(totalSec / 60)}m ${totalSec % 60}s`;
}

/** Formats how long ago `endedAt` was relative to `now` (e.g. `12m ago`). */
export function formatRelativeAgo(endedAt: number, now: number): string {
  const delta = Math.max(0, now - endedAt);
  if (delta < 60_000) return `${Math.max(1, Math.round(delta / 1000))}s ago`;
  if (delta < 3_600_000) return `${Math.round(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)}h ago`;
  return `${Math.round(delta / 86_400_000)}d ago`;
}

/** Static hint shown next to a setup step when the Manage Environments panel opens. */
export function formatLastRunHint(run: StepRun | undefined, now: number): string {
  if (run === undefined) return "Never";
  const when = new Date(run.endedAt).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  return `Last: ${when} (${formatRelativeAgo(run.endedAt, now)}) · took ${formatDurationMs(run.durationMs)}`;
}
