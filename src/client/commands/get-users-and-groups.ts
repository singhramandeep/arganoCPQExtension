// "Get Users and Groups" - reads the users of the chosen companies, all user groups and who is in them, and keeps what changed.

import * as vscode from "vscode";
import { isSameSite, siteIdOf, withKeptAccess } from "../../shared/cpq-users.ts";
import type { UsersAndGroups } from "../../shared/cpq-users.ts";
import { environmentPlatform } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { setupStepName } from "../../shared/environment-setup.ts";
import { changesBetween, hasChanges } from "../../shared/user-changes.ts";
import type { UserChanges } from "../../shared/user-changes.ts";
import { companiesToRead, fetchedMessage } from "../../shared/users-step.ts";
import { chooseEnvironment } from "../choose-environment.ts";
import type { ChosenEnvironment } from "../choose-environment.ts";
import { showErrorMessage } from "../dialogs.ts";
import { runFetch } from "../environment-fetch.ts";
import type { FetchRun } from "../environment-fetch.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import type { State } from "../steady-state.ts";
import type { StepOptions } from "../step-lock.ts";
import { chosenCompanies, rememberChoice } from "../users-choices.ts";
import { askKeepProduction, chooseCompanies, confirmNotice, placeOf } from "../users-questions.ts";
import { listCompanies, readPeople } from "../users-reading.ts";
import type { UsersPlace, UsersStore } from "../users-store.ts";
import { environmentArgument } from "./get-all-code.ts";

const STEP = "getUsersAndGroups";

export interface UsersStepDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  users: UsersStore<UserChanges>;
  /** From `steadyState`. */
  state: State;
}

const changesFound = new vscode.EventEmitter<UsersPlace>();
/** A fetch has finished and found changes: the moment to show them. */
export const onDidFindUserChanges = changesFound.event;

export async function getUsersAndGroupsCommand(deps: UsersStepDeps, source: unknown, options?: StepOptions): Promise<boolean> {
  const { service, output, state } = deps;
  const selected = await chooseEnvironment(service, output, environmentArgument(source));
  if (selected === null) return false;
  // Run All Steps asked before its first step.
  if (options === undefined && !(await confirmNotice(state, selected))) return false;
  const isKept = options === undefined ? await askKeepProduction(state, selected) : options.keepProductionUsers;
  if (isKept === null || (isKept !== undefined && !(await keepProduction(deps, selected, isKept)))) return false;

  const found: { changes: UserChanges | null } = { changes: null };
  const ok = await runFetch({ step: STEP, service, output, selected, options }, async (run) => {
    const data = await readAll(deps, run, selected, options);
    if (data === null) return null;
    const saved = await run.saveWhole(`the users and groups of ${selected.label}`, () => store(deps.users, placeOf(selected), data));
    found.changes = saved.changes;
    return fetchedMessage(selected.label, data, saved.changes, saved.isOtherSite);
  });
  if (ok && found.changes !== null && hasChanges(found.changes)) changesFound.fire(placeOf(selected));
  return ok;
}

/** Before CPQ is asked: without the tick the files of production go at once. */
async function keepProduction({ users, output }: UsersStepDeps, selected: ChosenEnvironment, isKept: boolean): Promise<boolean> {
  try {
    await users.setKeepProduction(placeOf(selected), isKept);
    return true;
  } catch (error) {
    log(output, `The choice to keep the production users of ${selected.label} could not be carried out`, error);
    const problem = isKept ? "The production users could not be saved on this computer" : "The files with production users could not be deleted. Close what uses them";
    void showErrorMessage(`${setupStepName(STEP)} did not start: ${problem}, then run it again. See Output > Oracle CPQ BML Workbench.`);
    return false;
  }
}

/** Who asked CPQ: the login, or the OAuth client, which decides what CPQ shows. */
const askerOf = (environment: Environment): string => (environmentPlatform(environment) === "fusion" ? (environment.oauthClientId ?? environment.username) : environment.username);

/** Null when the user stops at the choice of companies. */
async function readAll({ state }: UsersStepDeps, { environment, password, ask }: FetchRun, selected: ChosenEnvironment, options?: StepOptions): Promise<UsersAndGroups | null> {
  const place = placeOf(selected);
  const site = siteIdOf(environment.url);
  const list = await ask(`Reading the companies of ${selected.label}...`, (asking) => listCompanies({ ...asking, env: environment, password }));
  const last = chosenCompanies(state, place, site);
  const wanted = options?.companies;
  const chosen = wanted === undefined ? await chooseCompanies(list, last) : wanted === "last" ? last : wanted;
  if (chosen === null) return null;
  const { companies, everyCompany } = companiesToRead(list, chosen);
  await rememberChoice(state, place, { site, companies: [...chosen] });
  const people = await ask(`Getting the users and groups of ${selected.label}...`, (asking) => readPeople({ ...asking, env: environment, password }, companies, { hostLogin: list.hostLogin, everyCompany }));
  return { version: 1, fetchedAt: new Date().toISOString(), fetchedBy: askerOf(environment), site, companies, ...people };
}

/** Saves the fetch with the segments that were read before, and what changed since the last fetch. */
async function store(users: UsersStore<UserChanges>, place: UsersPlace, fetched: UsersAndGroups): Promise<{ changes: UserChanges | null; isOtherSite: boolean }> {
  const saved: { changes: UserChanges | null; isOtherSite: boolean } = { changes: null, isOtherSite: false };
  await users.replace(place, (before) => {
    const changes = changesBetween(before, fetched);
    Object.assign(saved, { changes, isOtherSite: !isSameSite(before, fetched) });
    return { data: withKeptAccess(before, fetched), summary: changes !== null && hasChanges(changes) ? changes : undefined };
  });
  return saved;
}
