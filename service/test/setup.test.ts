import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { projectOf, setUp, SetupError, STEPS, type Query } from "../setup.ts";
import { ADMIN, SUPABASE } from "./database.ts";

const EMAIL = "o'neil@example.com";
// PGlite has no pg_cron.
const steps = STEPS.filter(({ file }) => file !== "0004_daily_job.sql");

async function project({ hasUser = true } = {}): Promise<{ db: PGlite; query: Query; lines: string[]; say: (line: string) => void }> {
  const db = new PGlite();
  await db.exec(`${SUPABASE} create table auth.users (id uuid primary key, email text);`);
  if (hasUser) await db.query("insert into auth.users values ($1, $2)", [ADMIN, EMAIL]);
  const lines: string[] = [];
  return { db, query: async (sql) => (await db.exec(sql)).at(-1)?.rows as Record<string, unknown>[], lines, say: (line) => void lines.push(line) };
}

test("an empty project gets everything, and a second run changes nothing", async () => {
  const { db, query, lines, say } = await project();
  await setUp(query, EMAIL.toUpperCase(), say, steps);
  assert.equal(lines.filter((line) => line.includes("  done  ")).length, 5);
  assert.deepEqual((await db.query("select email from access.super_admins")).rows, [{ email: EMAIL }]);
  lines.length = 0;
  await setUp(query, EMAIL, say, steps);
  assert.equal(lines.filter((line) => line.includes("there already")).length, 5);
});

test("files that were run by hand are left alone", async () => {
  const { db, query, lines, say } = await project();
  for (const { file } of steps.slice(0, 3)) await db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  await setUp(query, EMAIL, say, steps);
  assert.deepEqual(lines.slice(0, 5).map((line) => line.includes("there already")), [true, true, true, false, false]);
});

test("without the user it says what to do, and the next run goes on", async () => {
  const { db, query, say } = await project({ hasUser: false });
  await assert.rejects(setUp(query, EMAIL, say, steps), (error) => error instanceof SetupError && /Add user/.test(error.message));
  await db.query("insert into auth.users values ($1, $2)", [ADMIN, EMAIL]);
  await setUp(query, EMAIL, say, steps);
});

test("the daily job is asked for only when pg_cron is there, and every file is a step", async () => {
  const asked: string[] = [];
  const daily = STEPS.filter(({ file }) => file === "0004_daily_job.sql");
  const query: Query = async (sql) => {
    asked.push(sql);
    return sql.includes("auth.users") ? [{ id: ADMIN }] : [{ yes: !sql.includes("cron.job") }];
  };
  await setUp(query, EMAIL, () => undefined, daily);
  assert.ok(!asked.some((sql) => sql.includes("from cron.job")));
  assert.ok(asked.some((sql) => sql.includes("cron.schedule")));
  const { readdirSync } = await import("node:fs");
  assert.deepEqual(readdirSync(new URL("../migrations/", import.meta.url)).sort(), STEPS.map(({ file }) => file));
});

test("the project is found in every form of its address", () => {
  const ref = "abcdefghijklmnopqrst";
  for (const text of [ref, `https://${ref}.supabase.co`, `https://${ref}.supabase.co/ `, `https://supabase.com/dashboard/project/${ref}/sql`]) assert.equal(projectOf(text), ref);
  for (const text of ["", "https://example.com", `https://${ref}.example.com`, `https://${ref}.supabase.co.example.com`]) assert.equal(projectOf(text), null);
});
