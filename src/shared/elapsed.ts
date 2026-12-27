// How long something has been running, as the user reads it. Pure.

/** `12 s`, or `1 min 5 s`. The settings page runs this same function in the browser, so it uses nothing from outside. */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** `Took 12 s.`, for the end of a message; empty for less than a second, which nobody needs to know. */
export const tookText = (startedAt: number, now = Date.now()): string => (now - startedAt < 1000 ? "" : `Took ${elapsedText(now - startedAt)}.`);

export const withTook = (message: string, startedAt: number): string => `${message} ${tookText(startedAt)}`.trimEnd();
