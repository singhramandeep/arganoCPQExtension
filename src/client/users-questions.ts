// What the step Get Users and Groups asks the user: the notice about personal data, whether production may be kept on this
// computer, and which companies to read. Run All Steps asks all of it before its first step.

import * as vscode from "vscode";
import { HOST_COMPANY, siteIdOf } from "../shared/cpq-users.ts";
import { withVariableName } from "../shared/cpq-names.ts";
import { environmentLabel } from "../shared/environment-tags.ts";
import { typedCompanies } from "../shared/users-step.ts";
import type { CompanyList } from "../shared/users-step.ts";
import { resolvePassword } from "./choose-environment.ts";
import type { SelectedEnvironment } from "./choose-environment.ts";
import { showInputBox, showQuickPick, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { withElapsed } from "./progress.ts";
import type { State } from "./steady-state.ts";
import type { StepOptions } from "./step-lock.ts";
import { choiceOf, chosenCompanies, rememberChoice } from "./users-choices.ts";
import { listCompanies } from "./users-reading.ts";
import { keepsProductionUsers } from "./users-store.ts";
import type { UsersPlace } from "./users-store.ts";

const NOTICE = [
  "This step gets names, login names, email addresses, groups and permissions of people.",
  "They are stored as readable files in the folder users-and-groups of this environment, without phone numbers and addresses. Git ignores that folder. A cloud backup of your workspace, such as OneDrive, still copies it.",
  "Users of a production site stay in memory until you close VS Code, unless you choose to keep them on this computer.",
].join("\n\n");

export const placeOf = ({ customer, environment }: SelectedEnvironment): UsersPlace => ({ customer, environment: environment.name });

/** Once for each environment, before its first fetch. False when the user stops. */
export async function confirmNotice(state: State, selected: SelectedEnvironment): Promise<boolean> {
  const place = placeOf(selected);
  if (choiceOf(state, place).isNoticeSeen === true) return true;
  const question = `Get the users and groups of ${environmentLabel(selected.customer, selected.environment)}? This is personal data.`;
  if ((await showWarningMessage(question, { modal: true, detail: NOTICE }, "Continue")) !== "Continue") return false;
  await rememberChoice(state, place, { isNoticeSeen: true });
  return true;
}

/** Undefined for an environment that is not production, where there is nothing to ask. Null when the user stops. */
export async function askKeepProduction(state: State, selected: SelectedEnvironment): Promise<boolean | undefined | null> {
  if (selected.environment.type === "non-prod") return undefined;
  const items = [{ label: "Keep production users on this computer", detail: "Without the tick they stay in memory until you close VS Code, and files from before are deleted now.", picked: keepsProductionUsers(state, placeOf(selected)) }];
  const chosen = await showQuickPick(items, { canPickMany: true, title: `Production: ${environmentLabel(selected.customer, selected.environment)}`, placeHolder: "Tick it to keep them, then choose OK", ignoreFocusOut: true });
  return chosen === undefined ? null : chosen.length > 0;
}

async function typeCompanies(status: number, last: readonly string[] | null): Promise<string[] | null> {
  const text = await showInputBox({
    title: "Companies to include",
    prompt: `CPQ does not list the companies for this login (HTTP ${status}). Type the login names of the partner organizations to include, with commas between them. Leave it empty for the own site only.`,
    value: (last ?? []).filter((login) => login !== HOST_COMPANY).join(", "),
    ignoreFocusOut: true,
  });
  return text === undefined ? null : typedCompanies(text);
}

/** The login names of the companies to read: the own site the first time, later those of the last time. Null when the user stops. */
export async function chooseCompanies({ companies, refusedWith }: CompanyList, last: readonly string[] | null): Promise<string[] | null> {
  if (refusedWith !== null) return typeCompanies(refusedWith, last);
  if (companies.length === 1) return [companies[0].login];
  const ticked = last ?? [HOST_COMPANY];
  const items = companies.map(({ login, name, isHost }) => ({
    label: isHost === true ? (name ?? "Own site") : withVariableName(name ?? login, login),
    description: isHost === true ? "own site" : "",
    picked: ticked.includes(login),
    login,
  }));
  const chosen = await showQuickPick(items, { canPickMany: true, title: "Companies to include", placeHolder: "The companies whose users you want to get", ignoreFocusOut: true });
  return chosen === undefined || chosen.length === 0 ? null : chosen.map(({ login }) => login);
}

type UsersAnswers = Pick<StepOptions, "companies" | "keepProductionUsers">;

/** Before Run All Steps: everything the step would ask. "failed" when the companies could not be read, null when the user stops. */
export async function askForUsers(service: EnvironmentService, output: vscode.OutputChannel, state: State, selected: SelectedEnvironment): Promise<UsersAnswers | "failed" | null> {
  if (!(await confirmNotice(state, selected))) return null;
  const keepProductionUsers = await askKeepProduction(state, selected);
  if (keepProductionUsers === null) return null;
  const last = chosenCompanies(state, placeOf(selected), siteIdOf(selected.environment.url));
  if (last !== null) return { companies: "last", keepProductionUsers };
  const password = await resolvePassword(service, selected);
  if (password === null) return null;
  const list = await listBeforeRun(output, selected, password);
  if (list === null || list === "failed") return list;
  const companies = await chooseCompanies(list, last);
  return companies === null ? null : { companies, keepProductionUsers };
}

async function listBeforeRun(output: vscode.OutputChannel, selected: SelectedEnvironment, password: string): Promise<CompanyList | "failed" | null> {
  const label = environmentLabel(selected.customer, selected.environment);
  const controller = new AbortController();
  try {
    return await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Reading the companies of ${label}...`, cancellable: true }, (progress, token) => {
      token.onCancellationRequested(() => controller.abort());
      return listCompanies({ env: selected.environment, password, signal: controller.signal, report: (message) => progress.report({ message }) });
    });
  } catch (error) {
    if (controller.signal.aborted) return null;
    log(output, `The companies of ${label} could not be listed`, error);
    return "failed";
  }
}
