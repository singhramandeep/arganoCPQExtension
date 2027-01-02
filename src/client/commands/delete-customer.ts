// "Delete Customer" and "Delete Environment": the settings, the password and the folder in one go. Nothing changes on CPQ.
// The folder goes first. When it cannot be deleted, the settings and the password stay, so the user can try again.

import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { parseSetupRecords, SETUP_RECORD_STATE_KEY, withoutStepRuns } from "../../shared/environment-setup.ts";
import { environmentLabel, environmentTitle } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import { parsePendingSteps, PENDING_STEPS_KEY } from "../../shared/pending-steps.ts";
import type { Environment } from "../../shared/environments.ts";
import { parseStepRunMap, STEP_RUN_STATE_KEY } from "../../shared/step-run.ts";
import { showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import type { State } from "../steady-state.ts";
import type { UsersStore } from "../users-store.ts";
import { folderToDelete, trashFolder } from "./delete-environment-folder.ts";
import type { DeleteFolderDeps } from "./delete-environment-folder.ts";

const DELETE = "Delete";
const DELETE_ALL = "Delete Everything";
const KEEP_FOLDERS = "Delete, but Keep the Files";
const KEEP_WITHOUT_USERS = "Delete, but Keep the Files without Users and Groups";

export interface DeleteDeps extends DeleteFolderDeps {
  service: Pick<EnvironmentService, "environmentFolder" | "labelOf" | "customers" | "saveCustomers" | "deletePassword">;
  users: Pick<UsersStore, "forget" | "hasFiles" | "remove">;
  /** Deletes what the Task cache has of an environment. */
  forgetTasks: (customer: string, environment: string) => Promise<void>;
}

interface Doomed {
  environment: Environment;
  folder: Awaited<ReturnType<typeof folderToDelete>>;
  /** CPQ users are stored in the folder. */
  hasUsers: boolean;
}

/** Removes the password and everything remembered about an environment. */
async function forgetEnvironment({ service, state, forgetTasks, users, output }: DeleteDeps, customer: string, environment: string): Promise<void> {
  await forgetTasks(customer, environment).catch((error: unknown) => log(output, `The task cache of ${customer} / ${environment} could not be deleted`, error));
  await users.forget({ customer, environment });
  await service.deletePassword(customer, environment);
  await state.update(STEP_RUN_STATE_KEY, withoutStepRuns(parseStepRunMap(state.get(STEP_RUN_STATE_KEY)), customer, environment));
  const key = environmentKey(customer, environment);
  await state.update(PENDING_STEPS_KEY, Object.fromEntries(Object.entries(parsePendingSteps(state.get(PENDING_STEPS_KEY))).filter(([k]) => k !== key)));
  await state.update(SETUP_RECORD_STATE_KEY, Object.fromEntries(Object.entries(parseSetupRecords(state.get(SETUP_RECORD_STATE_KEY))).filter(([k]) => k !== key)));
}

const hasOwnFolder = (doomed: readonly Doomed[]): boolean => doomed.some(({ folder }) => folder !== null && folder !== "open");
const buttonsFor = (doomed: readonly Doomed[]): string[] => [...(hasOwnFolder(doomed) ? [DELETE_ALL, KEEP_FOLDERS] : [DELETE]), ...(doomed.some(({ hasUsers }) => hasUsers) ? [KEEP_WITHOUT_USERS] : [])];

/** Personal data must not stay without the user knowing it. */
function usersWarning(doomed: readonly Doomed[]): string {
  const withUsers = doomed.filter(({ hasUsers }) => hasUsers).map(({ environment }) => environmentTitle(environment));
  if (withUsers.length === 0) return "";
  return `The users and groups of ${withUsers.join(", ")} are personal data. They stay in a folder that you keep, unless you choose "${KEEP_WITHOUT_USERS}". They do not go to the Recycle Bin then.${hasOwnFolder(doomed) ? ` "${DELETE_ALL}" deletes them too, also in a folder that is open in VS Code.` : ""}`;
}

/** What the user reads before anything is deleted. */
function warningOf(doomed: readonly Doomed[]): string {
  const lines = doomed.map(({ environment, folder }) => {
    const files = folder === null ? "no files on this computer" : folder === "open" ? "its folder is open in VS Code, so the files stay" : folder.losses;
    return `${environmentTitle(environment)}${environment.type === "prod" ? " (PRODUCTION)" : ""}: ${files}`;
  });
  return [
    lines.join("\n"),
    "The settings and passwords cannot be restored.",
    hasOwnFolder(doomed) ? "The folders go to the Recycle Bin, with attribute notes, saved reviews, developer documents, All Code, and users and groups." : "",
    usersWarning(doomed),
    "Nothing changes on the CPQ server.",
  ].filter((text) => text !== "").join("\n\n");
}

/** Deletes what the answer says. False when files could not be deleted; then nothing else of the environment goes. */
async function deleteFiles(deps: DeleteDeps, customer: string, { environment, folder, hasUsers }: Doomed, answer: string): Promise<boolean> {
  const isTrashed = answer === DELETE_ALL && folder !== null && folder !== "open";
  if (isTrashed) return trashFolder(deps, folder.root, customer, environment.name);
  // An open folder stays also with "Delete Everything"; its personal data does not.
  if (!hasUsers || (answer !== KEEP_WITHOUT_USERS && answer !== DELETE_ALL)) return true;
  try {
    await deps.users.remove({ customer, environment: environment.name });
    return true;
  } catch (error) {
    log(deps.output, `The users and groups of ${environmentLabel(customer, environment)} could not be deleted`, error);
    return false;
  }
}

async function removeSettings(service: DeleteDeps["service"], customerName: string, environmentName: string): Promise<void> {
  await service.saveCustomers(service.customers().map((c) => (c.name === customerName ? { ...c, environments: c.environments.filter((e) => e.name !== environmentName) } : c)));
}

async function doomedOf(deps: DeleteDeps, customer: string, environments: readonly Environment[]): Promise<Doomed[]> {
  const doomed: Doomed[] = [];
  for (const environment of environments) {
    doomed.push({ environment, folder: await folderToDelete(deps, customer, environment.name), hasUsers: deps.users.hasFiles({ customer, environment: environment.name }) });
  }
  return doomed;
}

/** Deletes one environment after the other. Gives the names of those that stay, because their files could not be deleted. */
async function deleteEach(deps: DeleteDeps, customer: string, doomed: readonly Doomed[], answer: string): Promise<string[]> {
  const kept: string[] = [];
  for (const one of doomed) {
    const { environment } = one;
    if (!(await deleteFiles(deps, customer, one, answer))) {
      kept.push(environmentLabel(customer, environment));
      continue;
    }
    await removeSettings(deps.service, customer, environment.name);
    await forgetEnvironment(deps, customer, environment.name);
  }
  return kept;
}

/** `environmentName`: only that environment; without it the customer and all its environments. */
export async function deleteFromSettings(deps: DeleteDeps, row?: { customerName?: string; environmentName?: string }): Promise<boolean> {
  const { service, lock, output } = deps;
  const customer = service.customers().find((c) => c.name === row?.customerName);
  const environments = customer?.environments.filter((e) => row?.environmentName === undefined || e.name === row.environmentName) ?? [];
  if (customer === undefined || (row?.environmentName !== undefined && environments.length === 0)) {
    void vscode.window.showInformationMessage("Right-click a customer or an environment in the CPQ Explorer to delete it.");
    return false;
  }
  const isCustomer = row?.environmentName === undefined;
  const label = isCustomer ? customer.name : environmentLabel(customer.name, environments[0]);
  const what = isCustomer ? `customer ${label}${environments.length === 0 ? "" : ` and ${counted(environments.length, "environment")}`}` : label;
  const place = isCustomer ? "" : environmentKey(customer.name, environments[0].name);
  return lock.run({ action: null, title: `Delete ${label}`, place }, async () => {
    const doomed = await doomedOf(deps, customer.name, environments);
    const detail = environments.length === 0 ? "It has no environments." : warningOf(doomed);
    const answer = await showWarningMessage(`Delete ${what}?`, { modal: true, detail }, ...buttonsFor(doomed));
    if (answer === undefined) return false;
    const kept = await deleteEach(deps, customer.name, doomed, answer);
    if (kept.length > 0) {
      void showWarningMessage(`${kept.join(", ")} ${kept.length === 1 ? "is" : "are"} not deleted, because the files could not be deleted. The settings and the password are still there.`);
      return kept.length < doomed.length;
    }
    if (isCustomer) await service.saveCustomers(service.customers().filter((c) => c.name !== customer.name));
    log(output, `Deleted ${what} from the settings`);
    void vscode.window.showInformationMessage(`Deleted ${what}.`);
    return true;
  });
}
