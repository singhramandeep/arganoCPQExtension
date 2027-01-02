// The steps of scripts/users-write-facts.ts. Each one answers an open question of ticket 12 and can be skipped.
import { isRecord } from "../../src/shared/environments.ts";
import { codeText, itemsOf } from "./privacy.ts";
import type { Json } from "./privacy.ts";
import { groupUsersPath, isOk, userPath } from "./site.ts";
import { changedFields, isSame, TEST_TITLE } from "./trial.ts";
import type { Change, Trial, Undo } from "./trial.ts";

export interface NewUser {
  login: string;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  sendsEmail: boolean;
}

const yes = (isTrue: boolean): string => (isTrue ? "yes" : "NO");
const DIFFERENT = "DOES NOT WORK AS DESCRIBED. Stop and ask before this is built.";
/** The codes that a new user gets from the test user. */
const CODES = ["type", "language", "currency", "numberFormat", "timeZone", "dateFormat", "units", "enabledForSso"];

const onlyCode = (value: unknown): unknown => (isRecord(value) && "value" in value ? { value: value.value } : (value ?? ""));

function patch(trial: Trial, title: string, body: Json, warning?: string): Change {
  return { title, method: "PATCH", path: trial.path, shownPath: trial.shownPath, body, warning };
}

/** Changes one field of the test user and offers to put it back. Null when it was skipped. */
async function tryField(trial: Trial, title: string, field: string, value: unknown): Promise<boolean | null> {
  const old = trial.user[field];
  const undo: Undo = {
    what: `${field} of the test user`,
    change: patch(trial, "", { [field]: onlyCode(old) }),
    isDone: async () => (await trial.readAgain(), isSame(trial.user[field], old)),
  };
  trial.remember(undo);
  const answer = await trial.send(patch(trial, title, { [field]: value }));
  if (answer === null) {
    trial.forget(undo);
    return null;
  }
  const changed = await trial.readAgain();
  const works = isSame(trial.user[field], value);
  trial.say(`- ${field} has the new value: ${yes(works)}`);
  const others = changed.filter((one) => one !== field);
  if (others.length > 0) {
    trial.say(`- other fields changed as well: ${trial.fieldNames(others)}. ${DIFFERENT}`);
    trial.leave(`other fields of the test user: ${trial.fieldNames(others)}`);
  }
  if (!changed.includes(field)) trial.noChange(undo, answer);
  else await trial.offerUndo(undo);
  return works;
}

export async function tryEdit(trial: Trial): Promise<void> {
  trial.say("\n## Editing one field");
  const value = trial.user.jobTitle === TEST_TITLE ? `${TEST_TITLE} 2` : TEST_TITLE;
  if ((await tryField(trial, "Change only the job title", "jobTitle", value)) === false) trial.say(`- ${DIFFERENT}`);
}

/** The codes for "not active" that other users have; 0 when nobody is inactive. */
async function inactiveCodes(trial: Trial): Promise<unknown[]> {
  const answer = await trial.site.get(`${trial.path.slice(0, trial.path.lastIndexOf("/"))}?limit=1000&fields=login,status`);
  const codes = new Map((itemsOf(answer.body) ?? []).map(({ status }) => [codeText(status), status]));
  trial.say(`- status codes of users on this site: ${[...codes.keys()].join(", ") || "none"}`);
  const values = [...codes.values()].filter(isRecord).map(({ value }) => value).filter((value) => value !== undefined && String(value) !== "1");
  return values.length > 0 ? values : [0];
}

export async function tryStatus(trial: Trial): Promise<void> {
  trial.say("\n## Inactivating and activating\n");
  trial.say(`- the test user has the status ${codeText(trial.user.status)}`);
  const current = isRecord(trial.user.status) ? String(trial.user.status.value) : null;
  if (current === null) return trial.say("- cannot be tried: CPQ did not send a status, so it could not be put back");
  for (const value of current === "1" ? await inactiveCodes(trial) : [1]) {
    const isOff = value !== 1;
    const works = await tryField(trial, isOff ? `Inactivate with the status ${JSON.stringify(value)}` : "Activate with the status 1", "status", { value });
    if (works === null) return;
    if (!works) continue;
    if (isOff) trial.inactiveStatus = value;
    else trial.inactiveStatus = Number(current);
    return trial.say(`- the status for an inactive user is ${typeof trial.inactiveStatus} ${String(trial.inactiveStatus)}`);
  }
  trial.say(`- PATCH cannot set the status. ${DIFFERENT}`);
}

interface GroupForm {
  name: string;
  body: (isAdded: boolean, login: string) => unknown;
}

const GROUP_FORMS: readonly GroupForm[] = [
  { name: "`operations` with add and remove", body: (isAdded, login) => ({ operations: [isAdded ? { op: "add", path: "/", value: { login } } : { op: "remove", path: `/${login}` }] }) },
  { name: "a list with ADD and REMOVE", body: (isAdded, login) => [isAdded ? { op: "ADD", path: login, value: { login } } : { op: "REMOVE", path: login }] },
];

/** False when the group was not put back, so that no other form may be tried. */
async function tryGroupForm(trial: Trial, company: string, group: string, form: GroupForm): Promise<boolean> {
  const members = async (): Promise<Set<string> | null> => (await trial.membersOf(company, group)) ?? (await trial.membersOf("_host", group));
  const before = await members();
  if (before === null) {
    trial.say("- cannot be tried: the users of the group cannot be read, so it could not be checked");
    return false;
  }
  const wasIn = before.has(trial.login);
  const change = (isAdded: boolean): Change => ({
    title: `${isAdded ? "Add the test user to" : "Remove the test user from"} the group, with ${form.name}`, method: "PATCH",
    path: groupUsersPath(company, group), shownPath: `/companies/${trial.shown(company)}/groups/<test group>/users`, body: form.body(isAdded, trial.login),
  });
  const undo: Undo = { what: `the test user ${wasIn ? "in" : "not in"} the test group`, change: change(wasIn), isDone: async () => (await members())?.has(trial.login) === wasIn };
  trial.remember(undo);
  const answer = await trial.send(change(!wasIn));
  if (answer === null) {
    trial.forget(undo);
    return true;
  }
  const after = await members();
  await trial.readAgain();
  if (after === null) return false;
  const works = after.has(trial.login) !== wasIn;
  trial.say(`- ${form.name}: ${works ? "works" : "changes nothing"}`);
  const others = [...new Set([...before, ...after])].filter((login) => login !== trial.login && before.has(login) !== after.has(login)).length;
  trial.say(`- only the named user changed: ${others === 0 ? "yes" : `NO, ${others} others. ${DIFFERENT}`}`);
  if (others > 0) trial.leave(`${others} other users of the test group`);
  if (works) await trial.offerUndo(undo);
  else trial.noChange(undo, answer);
  await trial.readAgain();
  return !trial.isPending(undo);
}

export async function tryGroup(trial: Trial, group: string | null): Promise<void> {
  trial.say("\n## Groups\n");
  if (group === null) return trial.say("- not tried, no group was chosen");
  for (const company of new Set(["_host", trial.company])) {
    trial.say(`- with ${company === "_host" ? "`_host`" : "the partner organization of the user"} in the address:`);
    for (const form of GROUP_FORMS) {
      if (await tryGroupForm(trial, company, group, form)) continue;
      return trial.say("- the other forms are not tried");
    }
  }
}

/** False when it was skipped or the list is not put back. */
async function tryPermissionList(trial: Trial, title: string, items: readonly Json[], all: readonly Json[]): Promise<boolean> {
  const path = `${trial.path}/accessPermissions`;
  const read = async (): Promise<Json[] | null> => itemsOf((await trial.site.get(path)).body);
  const hasList = async (list: readonly Json[]): Promise<boolean> => isSame({ items: await read() }, { items: list });
  const put = (list: readonly Json[], text = ""): Change => ({ title: text, method: "PUT", path, shownPath: `${trial.shownPath}/accessPermissions`, body: { items: list.map(({ links: _links, ...item }) => item) } });
  const undo: Undo = { what: "access permissions of the test user", change: put(all), isDone: () => hasList(all) };
  trial.remember(undo);
  const answer = await trial.send(put(items, title));
  if (answer === null) {
    trial.forget(undo);
    return false;
  }
  trial.say(`- the user has exactly the list that was sent: ${yes(await hasList(items))}`);
  await trial.readAgain();
  if (await hasList(all)) trial.noChange(undo, answer);
  else await trial.offerUndo(undo);
  await trial.readAgain();
  return !trial.isPending(undo);
}

export async function tryPermissions(trial: Trial): Promise<void> {
  trial.say("\n## Access permissions\n");
  const answer = await trial.site.get(`${trial.path}/accessPermissions?limit=1000`);
  const all = itemsOf(answer.body);
  const isWhole = isOk(answer) && all !== null && isRecord(answer.body) && answer.body.hasMore !== true;
  if (!isWhole) return trial.say("- not tried: the whole list could not be read, and what is not sent is removed");
  trial.say(`- the test user has ${all.length}`);
  if (all.length === 0) return trial.say("- not tried: give the test user an access permission in CPQ first");
  if (!(await tryPermissionList(trial, "Send the same list, which should change nothing", all, all))) return;
  await tryPermissionList(trial, "Send the list without its first entry, which should remove it", all.slice(1), all);
}

const NO_WAY_BACK = "The old password of the test user cannot be put back.";
const REAL_EMAIL = "CPQ can send a real email to the address of the test user.";

/** A change of the password, which cannot be read, so the person looks. */
async function tryPassword(trial: Trial, change: Change, questions: readonly string[]): Promise<void> {
  const answer = await trial.send(change);
  if (answer === null) return;
  const changed = await trial.readAgain();
  trial.say(`- fields of the user that changed: ${trial.fieldNames(changed)}`);
  if (!isOk(answer) && answer.status !== 0) return;
  trial.leave(`the password of the test user, after the step "${change.title}"`);
  for (const question of questions) await trial.askFact(question);
}

export async function tryPasswords(trial: Trial, { value, sendsEmail }: { value: string; sendsEmail: boolean }): Promise<void> {
  trial.say("\n## Passwords");
  const login = "Can the test user log in with the password that you typed?";
  await tryPassword(trial, patch(trial, "A password that is too weak, to see the message of the site", { password: "a", emailPassword: false }, `${NO_WAY_BACK} If CPQ accepts it, the next step sets a better one.`), []);
  await tryPassword(trial, patch(trial, "The password that you typed, without an email", { password: value, emailPassword: false }, NO_WAY_BACK), [login, "Must the test user choose a new password at that login?", "Did an email come all the same?"]);
  if (!sendsEmail) return trial.say("\nThe steps that send an email were not chosen.");
  await tryPassword(trial, patch(trial, "The password that you typed, with `emailPassword`", { password: value, emailPassword: true }, `${NO_WAY_BACK} ${REAL_EMAIL}`), ["Did the email come?", "Does the email have the password in it?"]);
  const reset = (title: string, body?: unknown): Change => ({ title, method: "POST", path: `${trial.path}/actions/resetPassword`, shownPath: `${trial.shownPath}/actions/resetPassword`, body, warning: `${NO_WAY_BACK} ${REAL_EMAIL}` });
  await tryPassword(trial, reset("Reset Password with the password that you typed in the body", { password: value }), ["Did an email come?", login]);
  await tryPassword(trial, reset("Reset Password without a body: CPQ makes a temporary password"), ["Did an email come?", "Must the test user choose a new password at the login with the temporary one?"]);
}

function newUserBody(trial: Trial, user: NewUser, group: string | null): Json {
  const { sendsEmail, ...typed } = user;
  const codes = Object.fromEntries(CODES.filter((field) => isRecord(trial.user[field])).map((field) => [field, onlyCode(trial.user[field])]));
  const permissions = itemsOf(trial.user.accessPermissions)?.map(({ links: _links, ...item }) => item);
  return {
    ...typed, emailPassword: sendsEmail, jobTitle: TEST_TITLE, status: { value: 1 }, ...codes,
    ...(group === null ? {} : { groups: { items: [{ variableName: group }] } }), ...(permissions === undefined ? {} : { accessPermissions: { items: permissions } }),
  };
}

function sayNewUser(trial: Trial, created: Json, body: Json, group: string | null): void {
  const { password: _password, emailPassword: _emailPassword, groups: _groups, ...sent } = body;
  const different = changedFields(sent, Object.fromEntries(Object.keys(sent).map((field) => [field, created[field]])));
  trial.say(`- fields that are not as they were sent: ${trial.fieldNames(different)}`);
  trial.say(`- status of the new user: ${codeText(created.status)}`);
  const groups = itemsOf(created.groups);
  if (group !== null) trial.say(`- the group came in the same call: ${groups === null ? "cannot be told" : yes(groups.some(({ variableName }) => variableName === group))}`);
}

/** The new user was made by this script, so a second try with its login harms nobody. */
async function tryTwice(trial: Trial, create: Change, body: Json, path: string): Promise<void> {
  const again = await trial.send({ ...create, title: "Create a user with the login that now exists, to see whether CPQ refuses it", body: { ...body, jobTitle: `${TEST_TITLE} 2`, emailPassword: false }, warning: "If CPQ does not refuse it, it can make a second user that cannot be deleted." });
  if (again === null || again.status === 0) return;
  const now = await trial.readUser(path);
  trial.say(`- a login that exists is refused: ${yes(!isOk(again))}; the user that was there changed: ${now === null ? "cannot be told" : now.jobTitle === TEST_TITLE ? "no" : `YES. ${DIFFERENT}`}`);
}

export async function tryCreate(trial: Trial, user: NewUser, group: string | null): Promise<void> {
  trial.say("\n## Creating a user\n");
  const path = userPath(trial.company, user.login);
  const existing = await trial.site.get(path);
  trial.say(`- asking for the login of the new user before: HTTP ${existing.status}`);
  if (existing.status !== 404) return trial.say(isOk(existing) ? "- not tried: this login exists" : `- not tried: CPQ does not say that the login is free. ${DIFFERENT}`);
  const body = newUserBody(trial, user, group);
  const create: Change = {
    title: "Create the new user", method: "POST", path: path.slice(0, path.lastIndexOf("/")), shownPath: `/companies/${trial.shown(trial.company)}/users`, body,
    warning: `CPQ cannot delete users, so this user stays on the site.${user.sendsEmail ? " CPQ sends a real email with the password." : ""}`,
  };
  const answer = await trial.send(create);
  if (answer === null) return;
  const created = await trial.readUser(path);
  trial.say(`- the new user is there: ${yes(created !== null)}`);
  if (created === null) return answer.status === 0 || isOk(answer) ? trial.leave("the new user, which could not be read") : undefined;
  sayNewUser(trial, created, body, group);
  const undo = inactivateNew(trial, path);
  if (isOk(answer)) {
    await tryTwice(trial, create, body, path);
    await trial.askFact("Log in to CPQ as the new user. Does the password that you typed work?");
    await trial.askFact("Must the new user choose a new password at the first login?");
    if (user.sendsEmail) await trial.askFact("Did the email for the new user come?");
  }
  if (undo !== null) await trial.offerUndo(undo);
}

function inactivateNew(trial: Trial, path: string): Undo | null {
  if (trial.inactiveStatus === undefined) {
    trial.leave("the new user is active, because the status for inactive is not known");
    return null;
  }
  const status = { value: trial.inactiveStatus };
  const shownPath = `/companies/${trial.shown(trial.company)}/users/<login of the new user>`;
  const undo: Undo = { what: "the new user, by making it inactive", change: { title: "", method: "PATCH", path, shownPath, body: { status } }, isDone: async () => isSame((await trial.readUser(path))?.status, status) };
  trial.remember(undo);
  return undo;
}
