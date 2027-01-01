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
import { folderToDelete, trashFolder } from "./delete-environment-folder.ts";
import type { DeleteFolderDeps } from "./delete-environment-folder.ts";

const DELETE = "Delete";
const DELETE_ALL = "Delete Everything";
const KEEP_FOLDERS = "Delete, but Keep the Files";

export interface DeleteDeps extends DeleteFolderDeps {
  service: Pick<EnvironmentService, "environmentFolder" | "labelOf" | "customers" | "saveCustomers" | "deletePassword">;
  /** Deletes what the Task cache has of an environment. */
  forgetTasks: (customer: string, environment: string) => Promise<void>;
}

interface Doomed {
  environment: Environment;
  folder: Awaited<ReturnType<typeof folderToDelete>>;
}

/** Removes the password and everything remembered about an environment. */
async function forgetEnvironment({ service, state, forgetTasks, output }: DeleteDeps, customer: string, environment: string): Promise<void> {
  await forgetTasks(customer, environment).catch((error: unknown) => log(output, `The task cache of ${customer} / ${environment} could not be deleted`, error));
  await service.deletePassword(customer, environment);
  await state.update(STEP_RUN_STATE_KEY, withoutStepRuns(parseStepRunMap(state.get(STEP_RUN_STATE_KEY)), customer, environment));
  const key = environmentKey(customer, environment);
  await state.update(PENDING_STEPS_KEY, Object.fromEntries(Object.entries(parsePendingSteps(state.get(PENDING_STEPS_KEY))).filter(([k]) => k !== key)));
  await state.update(SETUP_RECORD_STATE_KEY, Object.fromEntries(Object.entries(parseSetupRecords(state.get(SETUP_RECORD_STATE_KEY))).filter(([k]) => k !== key)));
}

/** What the user reads before anything is deleted. */
function warningOf(doomed: readonly Doomed[]): string {
  const lines = doomed.map(({ environment, folder }) => {
    const files = folder === null ? "no files on this computer" : folder === "open" ? "its folder is open in VS Code, so the files stay" : folder.losses;
    return `${environmentTitle(environment)}${environment.type === "prod" ? " (PRODUCTION)" : ""}: ${files}`;
  });
  const hasFolder = doomed.some(({ folder }) => folder !== null && folder !== "open");
  return [
    lines.join("\n"),
    "The settings and passwords cannot be restored.",
    hasFolder ? "The folders go to the Recycle Bin, with attribute notes, saved reviews, developer documents and All Code." : "",
    "Nothing changes on the CPQ server.",
  ].filter((text) => text !== "").join("\n\n");
}

async function removeSettings(service: DeleteDeps["service"], customerName: string, environmentName: string): Promise<void> {
  await service.saveCustomers(service.customers().map((c) => (c.name === customerName ? { ...c, environments: c.environments.filter((e) => e.name !== environmentName) } : c)));
}

/** `environmentName`: only that environment; without it the customer and all its environments. */
export async function deleteFromSettings(deps: DeleteDeps, row?: { customerName?: string; environmentName?: string }): Promise<boolean> {
  const { service, state, lock, output } = deps;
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
    const doomed: Doomed[] = [];
    for (const environment of environments) doomed.push({ environment, folder: await folderToDelete(deps, customer.name, environment.name) });
    const hasFolder = doomed.some(({ folder }) => folder !== null && folder !== "open");
    const detail = environments.length === 0 ? "It has no environments." : warningOf(doomed);
    const answer = await showWarningMessage(`Delete ${what}?`, { modal: true, detail }, ...(hasFolder ? [DELETE_ALL, KEEP_FOLDERS] : [DELETE]));
    if (answer === undefined) return false;

    const kept: string[] = [];
    for (const { environment, folder } of doomed) {
      if (answer === DELETE_ALL && folder !== null && folder !== "open" && !(await trashFolder(deps, folder.root, customer.name, environment.name))) {
        kept.push(environmentLabel(customer.name, environment));
        continue;
      }
      await removeSettings(service, customer.name, environment.name);
      await forgetEnvironment(deps, customer.name, environment.name);
    }
    if (kept.length > 0) {
      void showWarningMessage(`${kept.join(", ")} ${kept.length === 1 ? "is" : "are"} not deleted, because the folder could not be deleted. The settings and the password are still there.`);
      return kept.length < doomed.length;
    }
    if (isCustomer) await service.saveCustomers(service.customers().filter((c) => c.name !== customer.name));
    log(output, `Deleted ${what} from the settings`);
    void vscode.window.showInformationMessage(`Deleted ${what}.`);
    return true;
  });
}
