// The only way to change a CPQ user. The page or command asks the user first; this checks everything once more, reads the
// user, sends each request once and reads the user again. A log line here never says who was changed, or what.

import * as vscode from "vscode";
import { createWrite, fieldsWrite, groupWrite, NO_SUCH_USER_STATUS, passwordWrite, permissionsWrite, statusWrite } from "../shared/cpq-user-writes.ts";
import type { ChosenPassword, UserWrite } from "../shared/cpq-user-writes.ts";
import { isActive, isSameSite, siteIdOf, userKey } from "../shared/cpq-users.ts";
import type { AddressedGroup, CpqGroup, GroupRef, UserId } from "../shared/cpq-users.ts";
import { environmentKey, environmentPlatform } from "../shared/environments.ts";
import type { Environment } from "../shared/environments.ts";
import { changeText, outcomeOf } from "../shared/user-change-result.ts";
import type { ChangeOutcome, ChangeReport } from "../shared/user-change-result.ts";
import { driftOf, editOf, editOfNewUser, editProblems, fieldTitle, isEmptyEdit, newUserProblems, notTaken, statusDrift, takesUserAdmin, userForChange, withUser } from "../shared/user-edit.ts";
import type { Drift, NewUser, UserField, UserForChange, UserValues } from "../shared/user-edit.ts";
import type { OwnLogin, UserAction } from "../shared/user-gate.ts";
import { askAccessNow } from "./access-gate.ts";
import { noteFailed, noteRefused } from "./action-scope.ts";
import { resolvePassword } from "./choose-environment.ts";
import { CpqHttpError, fetchUserToChange, NoAnswerError, sendUserWrite, UserChangeRefusedError } from "./cpq-api.ts";
import { ownerKey } from "./cpq-tasks.ts";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { stopForUserChange } from "./user-change-gate.ts";
import type { UsersPlace, UsersStore } from "./users-store.ts";

export interface ChangeUserDeps {
  service: EnvironmentService;
  users: Pick<UsersStore, "dataOf" | "update">;
  output: vscode.OutputChannel;
}

export type UserChangeRequest =
  /** `before` is the user as the page opened it. */
  | { kind: "edit"; before: UserForChange; wanted: UserValues }
  | { kind: "status"; user: UserId; isActivated: boolean }
  | { kind: "password"; user: UserId; password: ChosenPassword }
  /** `source` has the values of the user that the new one is like. */
  | { kind: "create"; user: NewUser; source: UserValues; password: ChosenPassword };

export type UserChangeResult =
  /** Not allowed, and the user has a message; or the password of the environment was not given. */
  | { state: "stopped" }
  | { state: "notSent"; text: string }
  /** Show both values; the user decides again, from `now`. */
  | { state: "drift"; drift: Drift[]; now: UserForChange }
  /** `now` is null when the user is not there or could not be read. */
  | { state: "sent"; outcome: ChangeOutcome; text: string; now: UserForChange | null };

/** One environment with its password and what is needed to read a user there. */
interface Site {
  env: Environment;
  password: string;
  groups: readonly CpqGroup[];
}

/** One request, and what it does in words. */
interface Step {
  what: string;
  write: UserWrite;
}

/** A change that was sent, whether CPQ took all of it or not. */
export interface ChangedUser {
  place: UsersPlace;
  id: UserId;
  /** As CPQ has the user now; null when that could not be read. */
  now: UserForChange | null;
  /** BML can name the user by what changed. */
  isRenamed: boolean;
}
const changed = new vscode.EventEmitter<ChangedUser>();
/** For what shows this user elsewhere. The stored data has the change already. */
export const onDidChangeUser = changed.event;

const NAMES: readonly UserField[] = ["firstName", "lastName", "email"];
const isRenaming = (request: UserChangeRequest): boolean => request.kind === "create" || (request.kind === "edit" && editOf(request.before.values, request.wanted).fields.some((field) => NAMES.includes(field)));

interface Plan {
  steps: Step[];
  own: OwnLogin;
  /** What CPQ accepted and does not have. */
  missingIn: (now: UserForChange) => string[];
}

const STOPPED: UserChangeResult = { state: "stopped" };
const notSent = (text: string): UserChangeResult => ({ state: "notSent", text });
/** Without the words of an error, which can hold an address with a login. */
const statusOf = (error: unknown): string => (error instanceof CpqHttpError ? ` (HTTP ${error.status})` : "");

const idOf = (request: UserChangeRequest): UserId => (request.kind === "edit" ? request.before.user : request.user);

function actionOf(request: UserChangeRequest): UserAction {
  if (request.kind === "status") return request.isActivated ? "activate" : "inactivate";
  if (request.kind === "password") return "resetPassword";
  if (request.kind === "create") return "create";
  return takesUserAdmin(editOf(request.before.values, request.wanted), request.wanted) ? "removeUserAdmin" : "edit";
}

async function siteOf({ service, users }: ChangeUserDeps, place: UsersPlace): Promise<Site | null> {
  const selected = service.findEnvironment(place.customer, place.environment);
  const password = selected === null ? null : await resolvePassword(service, selected);
  return selected === null || password === null ? null : { env: selected.environment, password, groups: users.dataOf(place)?.groups ?? [] };
}

async function readNow({ env, password, groups }: Site, id: UserId): Promise<UserForChange> {
  const { user, details } = await fetchUserToChange(env, password, id);
  return userForChange(env, user, details, groups);
}

/** Reads a user for a page or a question. Null when the password was not given; a text when it could not be read. */
export async function readUserForChange(deps: ChangeUserDeps, place: UsersPlace, id: UserId): Promise<UserForChange | string | null> {
  const site = await siteOf(deps, place);
  if (site === null) return null;
  try {
    return await readNow(site, id);
  } catch (error) {
    noteFailed();
    log(deps.output, `A user on ${deps.service.labelOf(place.customer, place.environment)} could not be read${statusOf(error)}`);
    return `The user could not be read from CPQ${statusOf(error)}.`;
  }
}

// ---- what is sent ----

const isAddressed = (group: GroupRef): group is GroupRef & AddressedGroup => group.company !== null;
const nameOf = ({ name, variableName }: GroupRef): string => name || variableName;

/** The fields first, then one request per group, then the whole list of access permissions. */
function editPlan({ env, groups }: Site, { before, wanted }: Extract<UserChangeRequest, { kind: "edit" }>, now: UserForChange): Plan | UserChangeResult {
  const edit = editOf(before.values, wanted);
  if (isEmptyEdit(edit)) return notSent("Nothing was changed.");
  const problems = editProblems(before.values, wanted, groups);
  if (problems.length > 0) return notSent(problems.join(" "));
  const drift = driftOf(edit, { before: before.values, wanted, now: now.values });
  if (drift.length > 0) return { state: "drift", drift, now };
  const id = now.user;
  const groupSteps = (refs: readonly GroupRef[], isAdded: boolean): Step[] =>
    refs.filter(isAddressed).map((group) => ({ what: `${isAdded ? "added to" : "removed from"} the group ${nameOf(group)}`, write: groupWrite(env, id, group, isAdded) }));
  const steps: Step[] = [
    ...(edit.fields.length > 0 ? [{ what: edit.fields.map(fieldTitle).join(", "), write: fieldsWrite(env, id, wanted, edit.fields) }] : []),
    ...groupSteps(edit.joins, true),
    ...groupSteps(edit.leaves, false),
    ...(edit.hasPermissions ? [{ what: "access permissions", write: permissionsWrite(env, id, wanted.accessPermissions ?? []) }] : []),
  ];
  return { steps, own: now.own, missingIn: (after) => notTaken(edit, wanted, after.values) };
}

async function createPlan({ users }: ChangeUserDeps, place: UsersPlace, site: Site, { user, source, password }: Extract<UserChangeRequest, { kind: "create" }>): Promise<Plan | UserChangeResult> {
  const problems = newUserProblems(user, source, users.dataOf(place)?.users ?? []);
  if (problems.length > 0) return notSent(problems.join(" "));
  try {
    await readNow(site, user);
    return notSent("A user with this login already exists.");
  } catch (error) {
    if (!(error instanceof CpqHttpError) || error.status !== NO_SUCH_USER_STATUS) return notSent(`CPQ did not say whether this login is free${statusOf(error)}, so the user was not created.`);
  }
  return { steps: [{ what: "new user", write: createWrite(site.env, user, password) }], own: "no", missingIn: (after) => notTaken(editOfNewUser(user), user, after.values) };
}

async function planOf(deps: ChangeUserDeps, place: UsersPlace, site: Site, request: UserChangeRequest): Promise<Plan | UserChangeResult> {
  if (request.kind === "create") return createPlan(deps, place, site, request);
  let now: UserForChange;
  try {
    now = await readNow(site, idOf(request));
  } catch (error) {
    return notSent(`The user could not be read from CPQ${statusOf(error)}, so nothing was sent.`);
  }
  if (request.kind === "edit") return editPlan(site, request, now);
  if (request.kind === "password") return { steps: [{ what: "password", write: passwordWrite(site.env, now.user, request.password) }], own: now.own, missingIn: () => [] };
  const { isActivated } = request;
  const drift = statusDrift(now.user, isActivated);
  if (drift !== null) return { state: "drift", drift: [drift], now };
  return { steps: [{ what: "Status", write: statusWrite(site.env, now.user, isActivated) }], own: now.own, missingIn: ({ user }) => (isActive(user) === isActivated ? [] : ["Status"]) };
}

// ---- sending ----

function failureOf(what: string, error: unknown): NonNullable<ChangeReport["failed"]> {
  if (error instanceof NoAnswerError) return { what, isUncertain: true, why: "" };
  if (!(error instanceof UserChangeRefusedError)) return { what, isUncertain: false, why: `It was not sent: ${error instanceof Error ? error.message : String(error)}` };
  return { what, isUncertain: false, why: error.explanation === "" ? `CPQ refused it and gave no reason (HTTP ${error.status}).` : `CPQ says: ${error.explanation}` };
}

/** One after the other, and nothing more after the first one that fails. Null when nothing was sent because it is not allowed any more. */
async function sendSteps({ env, password }: Site, { steps }: Plan, isStopped: () => boolean): Promise<Pick<ChangeReport, "done" | "failed" | "notSent"> | null> {
  const done: string[] = [];
  const after = (index: number): string[] => steps.slice(index).map(({ what }) => what);
  for (const [index, { what, write }] of steps.entries()) {
    // Right before each request, because the settings can change while the one before it is on its way.
    if (isStopped()) return index === 0 ? null : { done, failed: null, notSent: after(index) };
    try {
      await sendUserWrite(env, password, write);
    } catch (error) {
      return { done, failed: failureOf(what, error), notSent: after(index + 1) };
    }
    done.push(what);
  }
  return { done, failed: null, notSent: [] };
}

async function readAgain(site: Site, id: UserId): Promise<UserForChange | "missing" | "unreadable"> {
  try {
    return await readNow(site, id);
  } catch (error) {
    return error instanceof CpqHttpError && error.status === NO_SUCH_USER_STATUS ? "missing" : "unreadable";
  }
}

/**
 * The stored data follows, so that the next fetch does not list the own change, but never the data of another site. A fetch
 * that ended meanwhile can have read this user before the change, so the user goes into it too. The change is done, also when this fails.
 */
async function store({ users, service, output }: ChangeUserDeps, place: UsersPlace, { env }: Site, { user }: UserForChange): Promise<void> {
  try {
    await users.update(place, (data) => (isSameSite({ site: siteIdOf(env.url) }, data) ? withUser(data, user) : null));
  } catch (error) {
    log(output, `The stored users of ${service.labelOf(place.customer, place.environment)} could not be updated after a change (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`);
  }
}

/** Another address, login, OAuth client or platform: what was read and asked before does not hold any more. */
const isOther = (customer: string, now: Environment, env: Environment): boolean =>
  environmentPlatform(now) !== environmentPlatform(env) || ownerKey({ customer, environment: now }) !== ownerKey({ customer, environment: env });

/** True, with a message, when the environment became another one meanwhile. */
function isMoved(service: EnvironmentService, { customer, environment }: UsersPlace, { env }: Site): boolean {
  const now = service.findEnvironment(customer, environment)?.environment;
  if (now === undefined || !isOther(customer, now, env)) return false;
  noteRefused("other");
  void showWarningMessage(`Not sent: the address or the login of ${service.labelOf(customer, environment)} was changed in your settings.`);
  return true;
}

/** What shows the users of this environment now is about the site that was changed. */
function isStillThere(service: EnvironmentService, { customer, environment }: UsersPlace, { env }: Site): boolean {
  const now = service.findEnvironment(customer, environment)?.environment;
  return now !== undefined && siteIdOf(now.url) === siteIdOf(env.url);
}

async function change(deps: ChangeUserDeps, place: UsersPlace, request: UserChangeRequest): Promise<UserChangeResult> {
  const { service, output } = deps;
  const action = actionOf(request);
  if (stopForUserChange(service, place, action, "no")) return STOPPED;
  const site = await siteOf(deps, place);
  if (site === null) return STOPPED;
  await askAccessNow();
  const isStopped = (own: OwnLogin): boolean => isMoved(service, place, site) || stopForUserChange(service, place, action, own);
  if (isStopped("no")) return STOPPED;
  const plan = await planOf(deps, place, site, request);
  if ("state" in plan) {
    if (plan.state === "drift") noteRefused("conflict");
    else noteFailed();
    return plan;
  }
  const sent = await sendSteps(site, plan, () => isStopped(plan.own));
  if (sent === null) return STOPPED;
  const now = await readAgain(site, idOf(request));
  if (typeof now === "object") await store(deps, place, site, now);
  if (isStillThere(service, place, site)) changed.fire({ place, id: idOf(request), now: typeof now === "object" ? now : null, isRenamed: isRenaming(request) });
  const isAccepted = sent.failed === null && sent.notSent.length === 0;
  const report: ChangeReport = { ...sent, notTaken: isAccepted && typeof now === "object" ? plan.missingIn(now) : [], now: typeof now === "object" ? "read" : now };
  const outcome = outcomeOf(report);
  if (outcome !== "done") noteFailed();
  log(output, `Changing a user on ${service.labelOf(place.customer, place.environment)}: ${outcome}`);
  return { state: "sent", outcome, text: changeText(report), now: typeof now === "object" ? now : null };
}

const running = new Set<string>();

/**
 * Call it after the user said yes. It checks the mode, production, the own login and the access of this moment, compares
 * the user with CPQ, sends each request once, and reads the user again. Never call it again by yourself after a result.
 */
export async function sendUserChange(deps: ChangeUserDeps, place: UsersPlace, request: UserChangeRequest): Promise<UserChangeResult> {
  const key = `${environmentKey(place.customer, place.environment)} ${userKey(idOf(request))}`;
  if (running.has(key)) return notSent("Another change of this user is still running.");
  running.add(key);
  try {
    return await change(deps, place, request);
  } finally {
    running.delete(key);
  }
}
