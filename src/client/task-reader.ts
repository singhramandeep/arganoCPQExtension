// Reads one CPQ task with its parts and files, for the page and for watched tasks.

import { isFinished } from "../shared/cpq-tasks.ts";
import type { CpqTask } from "../shared/cpq-tasks.ts";
import type { Environment } from "../shared/environments.ts";
import { CpqHttpError, fetchMigrationTask, fetchTask, fetchTaskFiles } from "./cpq-api.ts";

/** Null when CPQ no longer has the task. */
export async function readTask(environment: Environment, password: string, { id, isMigration }: Pick<CpqTask, "id" | "isMigration">, signal?: AbortSignal): Promise<CpqTask | null> {
  if (isMigration) return fetchMigrationTask(environment, password, id, signal);
  try {
    return await fetchTask(environment, password, id, signal);
  } catch (error) {
    if (error instanceof CpqHttpError && error.status === 404) return null;
    throw error;
  }
}

/** The task with the files it has now. */
export async function readTaskDetails(environment: Environment, password: string, known: Pick<CpqTask, "id" | "isMigration">, signal?: AbortSignal): Promise<CpqTask | null> {
  const task = await readTask(environment, password, known, signal);
  if (task === null) return null;
  try {
    const files = await fetchTaskFiles(environment, password, task.id, signal);
    return files.length === 0 ? task : { ...task, files };
  } catch (error) {
    // Oracle does not say what CPQ answers for a task that has no files (yet), or for a migration.
    if (error instanceof CpqHttpError && (error.status === 404 || error.status === 400) && (task.isMigration || !isFinished(task) || task.files.length === 0)) return task;
    throw error;
  }
}
