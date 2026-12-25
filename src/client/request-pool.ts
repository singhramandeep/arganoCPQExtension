// Sends many requests to CPQ, a few at a time.

/** Requests to CPQ at the same time. */
const CONCURRENT_REQUESTS = 5;

/** Calls `run` for each item. After a cancel it starts no new item; an error in `run` ends the whole call. */
export async function forEachRequest<T>(items: readonly T[], signal: AbortSignal | undefined, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length && signal?.aborted !== true) await run(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENT_REQUESTS, items.length) }, worker));
}
