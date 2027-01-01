// A real Postgres inside Node, with the roles, the default rights and the auth functions of Supabase.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

export const SUPABASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
`;
// 0004 needs pg_cron, which only Supabase has.
const MIGRATIONS = ["0001_tables.sql", "0002_extension_functions.sql", "0003_console_functions.sql", "0005_console_pages.sql", "0006_unconfirmed_computers.sql", "0007_dashboard.sql", "0008_dashboard_corrections.sql"];

export const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

export interface Caller {
  role: "anon" | "authenticated";
  ip?: string;
  headers?: Record<string, string>;
  userId?: string;
  aal?: "aal1" | "aal2";
}

export class TestDatabase {
  readonly db: PGlite;
  private constructor(db: PGlite) { this.db = db; }

  static async open(): Promise<TestDatabase> {
    const db = new PGlite();
    await db.exec(SUPABASE);
    for (const file of MIGRATIONS) await db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
    await db.query("insert into access.super_admins (user_id, email) values ($1, 'admin@example.com')", [ADMIN]);
    return new TestDatabase(db);
  }

  /** Runs SQL as a caller of the Data API does: with its role, headers and sign-in. */
  async as<T>(caller: Caller, sql: string, values: unknown[] = []): Promise<T[]> {
    return this.db.transaction(async (tx) => {
      const headers = { ...(caller.ip === undefined ? {} : { "cf-connecting-ip": caller.ip }), ...caller.headers };
      const claims = caller.userId === undefined ? {} : { sub: caller.userId, aal: caller.aal ?? "aal1" };
      await tx.query("select set_config('request.headers', $1, true), set_config('request.jwt.claims', $2, true)", [JSON.stringify(headers), JSON.stringify(claims)]);
      await tx.exec(`set local role ${caller.role}`);
      return (await tx.query<T>(sql, values)).rows;
    });
  }

  async call(name: string, payload: unknown, caller: Caller = { role: "anon", ip: "198.51.100.1" }): Promise<any> {
    const rows = await this.as<{ answer: unknown }>(caller, `select public.${name}($1::jsonb) as answer`, [JSON.stringify(payload)]);
    return rows[0].answer;
  }

  admin(name: string, payload?: unknown): Promise<any> {
    const caller: Caller = { role: "authenticated", userId: ADMIN, aal: "aal2" };
    if (payload !== undefined) return this.call(name, payload, caller);
    return this.as<{ answer: unknown }>(caller, `select public.${name}() as answer`).then((rows) => rows[0].answer);
  }

  async rows<T = any>(sql: string, values: unknown[] = []): Promise<T[]> {
    return (await this.db.query<T>(sql, values)).rows;
  }
}
