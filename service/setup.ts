// Sets up the database of the access service: runs the files of `migrations/` that are missing, makes a super admin and
// checks the result. `npm run service:setup` in the main folder. Safe to run again, also after files were run by hand.
//
// It uses the Management API of Supabase, so only https is needed. The access token is typed in this terminal, goes only to
// Supabase, and is never saved.

import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

export type Query = (sql: string) => Promise<Record<string, unknown>[]>;

interface Step {
  file: string;
  /** True when the last thing that the file makes is there. */
  isDone: string;
  /** Without this the question itself would fail. */
  onlyAfter?: string;
}

const has = (name: string): string => `select to_regprocedure('${name}') is not null as yes`;

export const STEPS: readonly Step[] = [
  { file: "0001_tables.sql", isDone: "select exists (select 1 from pg_trigger where tgname = 'change_log_stays') as yes" },
  { file: "0002_extension_functions.sql", isDone: has("access.clean_up()") },
  { file: "0003_console_functions.sql", isDone: has("public.admin_change_log(jsonb)") },
  { file: "0004_daily_job.sql", onlyAfter: "select to_regclass('cron.job') is not null as yes", isDone: "select exists (select 1 from cron.job where jobname = 'access-clean-up') as yes" },
  { file: "0005_console_pages.sql", isDone: has("public.admin_events(jsonb)") },
  { file: "0006_unconfirmed_computers.sql", isDone: "select exists (select 1 from pg_proc where proname = 'ext_return_generation' and prosrc like '%limits_for%') as yes" },
  { file: "0007_dashboard.sql", isDone: has("public.admin_inbox()") },
  { file: "0008_dashboard_corrections.sql", isDone: "select exists (select 1 from pg_proc where proname = 'admin_dashboard' and prosrc like '%not v.solved%') as yes" },
];

const CONSOLE_FUNCTIONS = ["admin_people()", "admin_state()", "admin_days(jsonb)", "admin_events(jsonb)", "admin_change_log(jsonb)", "admin_dashboard(jsonb)", "admin_inbox()"];

/** A problem that the person can solve; shown without technical details. */
export class SetupError extends Error {}

const textOf = (value: string): string => `'${value.replaceAll("'", "''")}'`;

export async function setUp(query: Query, email: string, say: (line: string) => void, steps: readonly Step[] = STEPS): Promise<void> {
  const isTrue = async (sql: string): Promise<boolean> => (await query(sql))[0]?.yes === true;
  for (const { file, isDone, onlyAfter } of steps) {
    if ((onlyAfter === undefined || (await isTrue(onlyAfter))) && (await isTrue(isDone))) {
      say(`  there already  ${file}`);
      continue;
    }
    try {
      // One call is one transaction: a file that fails changes nothing.
      await query(readFileSync(new URL(`./migrations/${file}`, import.meta.url), "utf8"));
    } catch (error) {
      if (error instanceof SetupError) throw error;
      throw new SetupError(`${file} failed, and changed nothing: ${error instanceof Error ? error.message : String(error)}`);
    }
    say(`  done           ${file}`);
  }

  const [user] = await query(`select id from auth.users where lower(email) = lower(${textOf(email)})`);
  if (user === undefined) {
    throw new SetupError("The database is ready, but this project has no user with that email. In Supabase open Authentication > Users > Add user > Create new user, tick Auto Confirm User, and run this command again.");
  }
  await query(`insert into access.super_admins (user_id, email) select id, email from auth.users where lower(email) = lower(${textOf(email)}) on conflict do nothing`);
  say("  super admin    the user with your email");

  for (const name of CONSOLE_FUNCTIONS) {
    const isReady = await isTrue(`select coalesce(has_function_privilege('authenticated', to_regprocedure('public.${name}'), 'execute'), false) as yes`);
    if (!isReady) throw new SetupError(`The console may not use ${name}. Was the database changed by hand?`);
  }
  // The Data API finds new functions only after this.
  await query("notify pgrst, 'reload schema'");
  say("  checked        the console can use its functions");
}

/** From the address of the project, its page in the dashboard, or the reference itself. Null when it is none of them. */
export function projectOf(text: string): string | null {
  const found = /^(?:https:\/\/)?([a-z]{20})(?:\.supabase\.co)?\/?$/.exec(text.trim()) ?? /^https:\/\/supabase\.com\/dashboard\/project\/([a-z]{20})(?:[/?#]|$)/.exec(text.trim());
  return found?.[1] ?? null;
}

const REFUSED: Readonly<Record<number, string>> = {
  401: "Supabase does not accept this access token. Make a new one and try again.",
  403: "This access token may not change this project. Use the account that owns the project.",
  404: "Supabase does not know this project. Check the project URL.",
  429: "Too many tries. Wait a minute, then run the command again.",
};

export const queryOf = (project: string, token: string): Query => async (sql) => {
  const response = await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: sql }),
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  }).catch((error: unknown) => {
    throw new SetupError("Supabase could not be reached. Check your network connection. If a step was running, run the command again: it continues where it stopped.", { cause: error });
  });
  const text = await response.text();
  const refused = REFUSED[response.status];
  if (refused !== undefined) throw new SetupError(refused);
  let answer: unknown;
  try {
    answer = JSON.parse(text === "" ? "[]" : text);
  } catch {
    throw new SetupError(`Supabase gave an answer that is not understood (${response.status}).`);
  }
  if (!response.ok) throw new Error(String((answer as { message?: unknown } | null)?.message ?? `status ${response.status}`));
  return Array.isArray(answer) ? (answer as Record<string, unknown>[]) : [];
};

/** One question. A secret answer is not shown while it is typed or pasted. */
function ask(question: string, { isSecret = false } = {}): Promise<string> {
  const output = isSecret ? new Writable({ write: (_part, _encoding, done) => done() }) : process.stdout;
  if (isSecret) process.stdout.write(question);
  const lines = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((done, failed) => {
    lines.once("SIGINT", () => (lines.close(), failed(new SetupError("Stopped."))));
    lines.question(isSecret ? "" : question, (answer) => {
      lines.close();
      if (isSecret) process.stdout.write("\n");
      done(answer.trim());
    });
  });
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) throw new SetupError("Run this in a terminal window, because it asks for your access token.");
  console.log("Sets up the database of the access service in your Supabase project.\n");
  const project = projectOf(await ask("Project URL (https://....supabase.co): "));
  if (project === null) throw new SetupError("This is not a project URL. It looks like https://abcdefghijklmnopqrst.supabase.co");
  const email = await ask("Your email in that project (Authentication > Users): ");
  if (!/^\S+@\S+$/.test(email)) throw new SetupError("This is not an email address.");
  console.log("\nMake an access token at https://supabase.com/dashboard/account/tokens. You can delete it there when this is done.");
  const token = await ask("Access token (sbp_..., not shown while you paste it): ", { isSecret: true });
  if (!token.startsWith("sbp_")) throw new SetupError("An access token starts with sbp_. The keys of the project (sb_secret_, sb_publishable_) do not work here.");
  console.log("");
  await setUp(queryOf(project, token), email, console.log);
  console.log("\nReady. Delete the access token, then start the console with: npm run console");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(`\n${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
