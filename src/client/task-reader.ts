// Reads one CPQ task with its parts and files, for the page and for watched tasks.

import { isFinished, MIGRATION_CATEGORIES } from "../shared/cpq-tasks.ts";
import type { CpqTask } from "../shared/cpq-tasks.ts";
import type { Environment } from "../shared/environments.ts";
import { CpqHttpError, fetchMigrationTask, fetchTask, fetchTaskFiles } from "./cpq-api.ts";

/** Null when CPQ no longer has the task. */
export async function readTask(environment: Environment, password: string, { id, isMigration }: Pick<CpqTask, "id" | "isMigration">, signal?: AbortSignal): Promise<CpqTask | null> {
  try {
    return await (isMigration ? fetchMigrationTask : fetchTask)(environment, password, id, signal);
  } catch (error) {
    if (error instanceof CpqHttpError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Files, cancel and delete work only with the number in `/tasks`, and there the number of a migration can belong to another
 * task. True only when CPQ has the same task there. Oracle does not document this, so any doubt means no.
 */
export async function hasNumberInTasks(environment: Environment, password: string, task: Pick<CpqTask, "id" | "isMigration" | "name">, signal?: AbortSignal): Promise<boolean> {
  if (!task.isMigration) return true;
  const found = await readTask(environment, password, { id: task.id, isMigration: false }, signal);
  return found !== null && found.name === task.name && (found.code === null || MIGRATION_CATEGORIES.includes(found.code));
}

/** The task with the files it has now. */
export async function readTaskDetails(environment: Environment, password: string, known: Pick<CpqTask, "id" | "isMigration">, signal?: AbortSignal): Promise<CpqTask | null> {
  const task = await readTask(environment, password, known, signal);
  if (task === null || !(await hasNumberInTasks(environment, password, task, signal))) return task;
  try {
    const files = await fetchTaskFiles(environment, password, task.id, signal);
    return files.length === 0 ? task : { ...task, files };
  } catch (error) {
    // Oracle does not say what CPQ answers for a task that has no files (yet).
    if (error instanceof CpqHttpError && (error.status === 404 || error.status === 400) && (task.isMigration || !isFinished(task) || task.files.length === 0)) return task;
    throw error;
  }
}
