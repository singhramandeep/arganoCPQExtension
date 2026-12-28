// Long work in the extension stops everything else, also the seconds in a notification. Loops over many scripts pause here.

const LONGEST_STRETCH_MS = 100;

/** Call and await the result in a loop: it gives control back when the work since the last pause took too long. */
export function breather(stretchMs = LONGEST_STRETCH_MS): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < stretchMs) return;
    await new Promise<void>((resume) => setTimeout(resume, 0));
    since = performance.now();
  };
}

/** Runs work that is written as a generator, with a pause where it yields. */
export async function withPauses<T>(work: Iterator<undefined, T>): Promise<T> {
  const pause = breather();
  for (;;) {
    const { done, value } = work.next();
    if (done === true) return value;
    await pause();
  }
}

/** The same work at once, for callers that cannot wait. */
export function atOnce<T>(work: Iterator<undefined, T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done === true) return value;
  }
}
