// Reads one CPQ task with its parts and files, for the page and for watched tasks.

import { MIGRATION_CATEGORIES, withFile } from "../shared/cpq-tasks.ts";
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
  if (task === null) return null;
  if (!(await hasNumberInTasks(environment, password, task, signal))) return { ...task, filesNote: `CPQ gives the files of a task only by its number, and does not show that number ${task.id} is this migration. Open the files on the CPQ site.` };
  try {
    const files = await fetchTaskFiles(environment, password, task.id, signal);
    // A file that only the result names stays.
    return { ...task, files: task.files.reduce((all, { name }) => withFile(all, name), files) };
  } catch (error) {
    // Oracle does not say what CPQ answers for a task that has no files (yet).
    if (error instanceof CpqHttpError && (error.status === 404 || error.status === 400) ) return { ...task, filesNote: `CPQ did not give the list of files (HTTP ${error.status}).` };
    throw error;
  }
}
