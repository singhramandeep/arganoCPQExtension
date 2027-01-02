// Answers ticket 12 of specs/users-and-groups on a real non-production site: how do the calls that CHANGE a user work?
// It changes one test user that you choose. Before each write it shows what will be sent, and sends it only after you type
// SEND. Nothing is sent twice, and every value that was changed is offered to be put back. It refuses production, read-only
// environments and the login that it signs in with. The report has no names, logins, emails, passwords, groups or addresses.
//
//   node --use-system-ca scripts/users-write-facts.ts [path of the report]
import { pathToFileURL } from "node:url";
import type { Environment } from "../src/shared/environments.ts";
import { ask, askHidden } from "./cpq-facts.ts";
import { codeText } from "./site-facts/privacy.ts";
import { chooseNonProduction, reportPath, reportTo, StopError } from "./site-facts/site.ts";
import type { Terminal } from "./site-facts/site.ts";
import { isOwnLogin, refusalOf, Trial } from "./site-facts/trial.ts";
import type { Dialog } from "./site-facts/trial.ts";
import { tryCreate, tryEdit, tryGroup, tryPasswords, tryPermissions, tryStatus } from "./site-facts/write-steps.ts";
import type { NewUser } from "./site-facts/write-steps.ts";

export interface Input {
  /** `_host`, or the login name of a partner organization. */
  company: string;
  login: string;
  /** The variable name of a group that the test user may join and leave. */
  group: string | null;
  /** Null: no password is changed. */
  password: { value: string; sendsEmail: boolean } | null;
  /** Null: no user is created. */
  create: NewUser | null;
}

function stopBeforeStart(env: Environment, input: Input): void {
  const reason = refusalOf(env, env.url);
  if (reason !== null) throw new Error(`${reason} Nothing was sent.`);
  if (input.login.trim() === "") throw new Error("A test user is needed. Nothing was sent.");
  if ([input.login, input.create?.login ?? ""].some((login) => isOwnLogin(env, login))) throw new Error("This is the login that the script signs in with. Choose another test user. Nothing was sent.");
}

/** The words that are shown instead of what was typed. */
function namesOf({ company, login, group, password, create }: Input): Map<string, string> {
  const names: [string | undefined, string][] = [
    [company === "_host" ? undefined : company, "<partner organization>"], [group ?? undefined, "<test group>"],
    [create?.email, "<email of the new user>"], [create?.firstName, "<first name>"], [create?.lastName, "<last name>"], [create?.login, "<login of the new user>"],
    [login, "<login of the test user>"], [create?.password, "<password of the new user>"], [password?.value, "<the password that you typed>"],
  ];
  return new Map(names.filter((name): name is [string, string] => name[0] !== undefined && name[0] !== ""));
}

/** False when the test user is, or could be, the user of this login. */
async function isOtherUser(trial: Trial, env: Environment): Promise<boolean> {
  const { login, oauthClientId } = trial.user;
  const isOwnClient = env.platform === "fusion" && typeof oauthClientId === "string" && oauthClientId.trim() === env.oauthClientId?.trim();
  if (isOwnClient || (typeof login === "string" && isOwnLogin(env, login))) {
    trial.say("Stopped: this is the user that the script signs in with. Nothing was changed.");
    return false;
  }
  if (env.platform !== "fusion" || (typeof oauthClientId === "string" && oauthClientId !== "")) return true;
  trial.say("CPQ did not send the OAuth client of the test user, so the script cannot tell whether it signs in as this user.");
  const isSure = (await trial.askExactly("Type NOT MINE when you are certain that it is another user: ")).trim() === "NOT MINE";
  if (!isSure) trial.say("Stopped: not confirmed. Nothing was changed.");
  return isSure;
}

async function runSteps(trial: Trial, { group, password, create }: Input): Promise<void> {
  await tryEdit(trial);
  await tryStatus(trial);
  await tryGroup(trial, group);
  await tryPermissions(trial);
  if (password !== null) await tryPasswords(trial, password);
  else trial.say("\nThe steps for passwords were not chosen.");
  if (create !== null) await tryCreate(trial, create, group);
  else trial.say("\nThe step that creates a user was not chosen.");
}

export async function run(env: Environment, password: string, typed: Input, dialog: Dialog): Promise<void> {
  const input = { ...typed, login: typed.login.trim(), company: typed.company.trim() || "_host" };
  stopBeforeStart(env, input);
  const trial = new Trial(env, password, dialog, input, namesOf(input));
  trial.say(`Platform: ${env.platform ?? "standalone"}. The test user is of ${input.company === "_host" ? "the own company" : "a partner organization"}.`);
  try {
    const user = await trial.readUser();
    if (user === null) return trial.say("Stopped: the test user could not be read. Nothing was changed.");
    trial.user = user;
    trial.say(`The test user was read: status ${codeText(user.status)}, type ${codeText(user.type)}.`);
    if (!(await isOtherUser(trial, env))) return;
  } catch (error) {
    if (!(error instanceof StopError)) throw error;
    return trial.say(`Stopped: ${error.message}`);
  }
  try {
    await runSteps(trial, input);
  } catch (error) {
    trial.say(`\nStopped: ${error instanceof StopError ? error.message : "the script has an error."}`);
    if (!(error instanceof StopError)) throw error;
  } finally {
    await trial.finish();
  }
}

const isYes = (typed: string): boolean => ["y", "yes"].includes(typed.trim().toLowerCase());

async function askNewUser({ ask: askLine, askHidden: askSecret }: Terminal): Promise<NewUser> {
  const [login, email, firstName, lastName] = [await askLine("  Its login: "), await askLine("  Its email, an address of yours: "), await askLine("  Its first name: "), await askLine("  Its last name: ")].map((text) => text.trim());
  const password = await askSecret("  Its password (not shown): ");
  if ([login, email, firstName, lastName, password].includes("")) throw new Error("A new user needs all of these. Nothing was sent.");
  const sendsEmail = isYes(await askLine("  Let CPQ send a real email with the password to that address? (y, Enter: no): "));
  return { login, email, firstName, lastName, password, sendsEmail };
}

async function askPasswords({ ask: askLine, askHidden: askSecret }: Terminal): Promise<Input["password"]> {
  if (!isYes(await askLine("Try the steps for passwords? They change the password of the test user, and the old password cannot be put back. (y, Enter: no): "))) return null;
  const value = await askSecret("  A new password for the test user (not shown): ");
  if (value === "") throw new Error("A password is needed for these steps. Nothing was sent.");
  return { value, sendsEmail: isYes(await askLine("  Also the steps that send a real email to the address of the test user? (y, Enter: no): ")) };
}

/** Everything personal is typed here, before the part that is pasted. */
export async function collectInput(env: Environment, terminal: Terminal): Promise<Input> {
  const company = (await terminal.ask("Company of the test user (Enter: your own site, or the login name of a partner organization): ")).trim() || "_host";
  const login = (await terminal.ask("Login of the test user that may be changed: ")).trim();
  stopBeforeStart(env, { company, login, group: null, password: null, create: null });
  const group = (await terminal.ask("Variable name of a test group that this user may join and leave (Enter: do not try groups): ")).trim() || null;
  const password = await askPasswords(terminal);
  const isCreating = isYes(await terminal.ask("Also create a new user? CPQ cannot delete users, so it stays on the site, and it can get a real email. (y, Enter: no): "));
  const input: Input = { company, login, group, password, create: isCreating ? await askNewUser(terminal) : null };
  stopBeforeStart(env, input);
  return input;
}

async function main(): Promise<void> {
  const path = reportPath(process.argv[2], "facts-write.md");
  const { label, env, now } = await chooseNonProduction();
  const reason = refusalOf(env, env.url);
  if (reason !== null) throw new Error(`${reason} Nothing was sent.`);
  const password = await askHidden(`Password of ${label} (not shown): `);
  const input = await collectInput(env, { ask, askHidden, say: (line) => console.log(line) });
  // What was typed and shown above stays out of the part that is pasted.
  console.log("\n----- copy from here -----");
  await run(env, password, input, { say: reportTo(path, "Changing a test user"), ask, now });
  console.log(`----- to here -----\nThe report is in ${path}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "The script failed.");
    process.exitCode = 1;
  });
}
