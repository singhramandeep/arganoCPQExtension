// How long something has been running, as the user reads it. Pure.

/** `12 s`, or `1 min 5 s`. The settings page runs this same function in the browser, so it uses nothing from outside. */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** When the work that is shown started. */
export interface Clock {
  startedAt: number;
  /** The number of the setup step, only while Run All Steps runs. */
  number?: number;
  /** When Run All Steps started. */
  totalSince?: number;
}

/** `12 s`, or `Step 3: 12 s · Total: 1 min 40 s` during Run All Steps. The settings page runs this function too, and passes `text`. */
export function clockText({ startedAt, number, totalSince }: Clock, now: number, text: (ms: number) => string = elapsedText): string {
  const time = text(Math.max(0, now - startedAt));
  return number === undefined || totalSince === undefined ? time : `Step ${number}: ${time} · Total: ${text(Math.max(0, now - totalSince))}`;
}

/** `Took 12 s.`, for the end of a message; empty for less than a second, which nobody needs to know. */
export const tookText = (startedAt: number, now = Date.now()): string => (now - startedAt < 1000 ? "" : `Took ${elapsedText(now - startedAt)}.`);

export const withTook = (message: string, startedAt: number): string => `${message} ${tookText(startedAt)}`.trimEnd();
