// Which environment a command works on, where its folder is, and its password.

import * as vscode from "vscode";
import { environmentLabel } from "../shared/environment-tags.ts";
import { environmentKey, resolvePreselectedEnvironment } from "../shared/environments.ts";
import type { Environment } from "../shared/environments.ts";
import { kindWords } from "../shared/read-only.ts";
import type { ScriptEnvironmentArg } from "../shared/features/hover-commands.ts";
import { showErrorMessage, showInputBox, showQuickPick, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { stepLock } from "./step-lock.ts";

export interface SelectedEnvironment {
  customer: string;
  environment: Environment;
}

/** Shows the configured environments. `placeHolder` says what the choice is for (download, validate, save, deploy). */
export async function pickEnvironment(
  service: EnvironmentService,
  placeHolder = "Choose a CPQ environment to download BML code from",
): Promise<SelectedEnvironment | null> {
  const items = service.customers().flatMap((c) =>
    c.environments.map((e) => ({
      label: environmentLabel(c.name, e),
      description: kindWords(e),
      detail: e.url,
      customer: c.name,
      environment: e,
    })),
  );
  if (items.length === 0) {
    void showWarningMessage("No CPQ environments configured yet. Run 'BML: Manage Customer Environments' first.");
    return null;
  }
  const picked = await showQuickPick(items, { placeHolder });
  return picked === undefined ? null : { customer: picked.customer, environment: picked.environment };
}

/** A link in a hover names only its script; the configured environment is looked up here. */
function environmentOfScript(service: EnvironmentService, preselected: unknown): SelectedEnvironment | null {
  const { scriptPath } = (preselected ?? {}) as Partial<ScriptEnvironmentArg>;
  const found = typeof scriptPath === "string" ? service.detect(scriptPath) : null;
  return found === null ? null : { customer: found.customer.name, environment: found.environment };
}

/** Resolves a preselected argument strictly against configured environments (never trusting caller-supplied URLs or usernames), or opens the picker when omitted. */
export async function resolveSelectedEnvironment(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<SelectedEnvironment | null> {
  const resolved = preselected === undefined ? await pickEnvironment(service) : (environmentOfScript(service, preselected) ?? resolvePreselectedEnvironment(service.customers(), preselected));
  if (resolved !== null) stepLock.picked(environmentKey(resolved.customer, resolved.environment.name));
  else if (preselected === undefined) return null;
  if (resolved === null) {
    log(output, "Ignored unrecognized or unconfigured preselected environment argument.");
    void showWarningMessage("The requested CPQ environment is not configured.");
    return null;
  }
  return resolved;
}

export async function resolvePassword(service: EnvironmentService, selected: SelectedEnvironment): Promise<string | null> {
  const saved = await service.getPassword(selected.customer, selected.environment.name);
  if (saved !== undefined && saved !== "") return saved;
  const entered = await showInputBox({
    prompt: `Password for ${selected.environment.username} (${environmentLabel(selected.customer, selected.environment)})`,
    password: true,
    ignoreFocusOut: true,
  });
  if (entered === undefined || entered === "") return null;
  await service.setPassword(selected.customer, selected.environment.name, entered);
  return entered;
}

/** An environment with the folder that its files are in, or will be in. */
export interface ChosenEnvironment extends SelectedEnvironment {
  /** `Acme / DEV`. */
  label: string;
  root: string;
}

/** The environment of the argument, or the one the user picks. Null, with a message, when there is none or no folder is open. */
export async function chooseEnvironment(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected: unknown,
  noFolder = "Open a workspace folder first.",
): Promise<ChosenEnvironment | null> {
  if ((vscode.workspace.workspaceFolders ?? []).length === 0) {
    void showErrorMessage(noFolder);
    return null;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return null;
  const root = service.folderOrNew(selected.customer, selected.environment.name);
  return root === null ? null : { ...selected, label: environmentLabel(selected.customer, selected.environment), root };
}
