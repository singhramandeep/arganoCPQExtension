// Reads the number of records of Data tables, a few at a time. It never reads records.

import { withRowCount } from "../shared/data-tables.ts";
import type { DataTablesFile } from "../shared/data-tables.ts";
import { fetchDataTableRowCount } from "./cpq-api.ts";

/** Requests to CPQ at the same time. */
export const CONCURRENT_REQUESTS = 5;

type CpqEnv = Parameters<typeof fetchDataTableRowCount>[0];

export interface CountHooks {
  signal?: AbortSignal;
  onProgress?: (done: number, tableName: string) => void;
  onError: (tableName: string, error: unknown) => void;
}

/** Returns `file` with the new counts. A table whose count failed, or that was not reached before a cancel, keeps its earlier number and date. */
export async function updateRecordCounts(env: CpqEnv, password: string, file: DataTablesFile, tableNames: readonly string[], hooks: CountHooks): Promise<{ file: DataTablesFile; failed: number }> {
  let updated = file;
  let failed = 0;
  let done = 0;
  let next = 0;
  const cancelled = (): boolean => hooks.signal?.aborted === true;
  const worker = async (): Promise<void> => {
    while (next < tableNames.length && !cancelled()) {
      const name = tableNames[next++];
      try {
        const count = await fetchDataTableRowCount(env, password, name, hooks.signal);
        updated = withRowCount(updated, name, count, new Date().toISOString());
      } catch (error) {
        if (cancelled()) return;
        failed++;
        hooks.onError(name, error);
      }
      hooks.onProgress?.(++done, name);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENT_REQUESTS, tableNames.length) }, worker));
  return { file: updated, failed };
}
