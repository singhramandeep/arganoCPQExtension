// Supabase on this computer, for the test of the console: the real functions of the database behind a small copy of the
// Data API and of the sign-in with an authenticator.

import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ADMIN, TestDatabase } from "./database.ts";

export const PASSWORD = "correct horse";
export const CODE = "123456";

export class FakeSupabase {
  readonly db: TestDatabase;
  url = "";
  /** How often a changing function was called. */
  readonly calls: string[] = [];
  private isEnrolled = false;
  private readonly factor = randomUUID();
  /** Access token to level. */
  private readonly tokens = new Map<string, "aal1" | "aal2">();
  /** Each one works once. */
  private readonly refreshTokens = new Map<string, "aal1" | "aal2">();
  /** The functions that the database does not have yet. */
  isSetUp = true;
  private readonly server = createServer((request, response) => void this.answer(request, response).catch((error: unknown) => this.send(response, 500, { message: String(error) })));

  private constructor(db: TestDatabase) {
    this.db = db;
  }

  static async start(port = 0): Promise<FakeSupabase> {
    const fake = new FakeSupabase(await TestDatabase.open());
    // Node closes a quiet connection after 5 seconds; a browser that sends at that moment gets an error.
    fake.server.keepAliveTimeout = 0;
    await new Promise<void>((done) => fake.server.listen(port, "127.0.0.1", done));
    fake.url = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
    return fake;
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private send(response: ServerResponse, status: number, body?: unknown): void {
    response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization", "access-control-allow-methods": "*" });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  }

  private session(level: "aal1" | "aal2"): object {
    const token = randomUUID();
    const refresh = randomUUID();
    this.tokens.set(token, level);
    this.refreshTokens.set(refresh, level);
    return { access_token: token, refresh_token: refresh, token_type: "bearer", expires_in: 3600, user: { id: ADMIN } };
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === "OPTIONS") return this.send(response, 204);
    let text = "";
    for await (const part of request) text += String(part);
    const body = (text === "" ? {} : JSON.parse(text)) as Record<string, unknown>;
    const level = this.tokens.get((request.headers.authorization ?? "").replace(/^Bearer /, ""));
    const { pathname, searchParams } = new URL(request.url ?? "", this.url);

    if (pathname === "/auth/v1/token") {
      if (searchParams.get("grant_type") === "refresh_token") {
        const kept = this.refreshTokens.get(String(body.refresh_token));
        this.refreshTokens.delete(String(body.refresh_token));
        return kept === undefined ? this.send(response, 400, { error_code: "refresh_token_not_found" }) : this.send(response, 200, this.session(kept));
      }
      const isRight = searchParams.get("grant_type") === "password" && body.email === "admin@example.com" && body.password === PASSWORD;
      return isRight ? this.send(response, 200, this.session("aal1")) : this.send(response, 400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
    }
    if (pathname.startsWith("/auth/v1/") && level === undefined) return this.send(response, 401, {});
    if (pathname === "/auth/v1/user") return this.send(response, 200, { id: ADMIN, factors: this.isEnrolled ? [{ id: this.factor, status: "verified", factor_type: "totp" }] : [] });
    if (pathname === "/auth/v1/factors") return this.send(response, 200, { id: this.factor, type: "totp", totp: { qr_code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1 1h3v3H1z"/></svg>`, secret: "JBSWY3DP", uri: "otpauth://totp/x" } });
    if (pathname === `/auth/v1/factors/${this.factor}/challenge`) return this.send(response, 200, { id: randomUUID(), type: "totp", expires_at: 0 });
    if (pathname === `/auth/v1/factors/${this.factor}/verify`) {
      if (body.code !== CODE) return this.send(response, 422, { error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" });
      this.isEnrolled = true;
      return this.send(response, 200, this.session("aal2"));
    }
    if (pathname === "/auth/v1/logout") {
      this.tokens.clear();
      this.refreshTokens.clear();
      return this.send(response, 204);
    }
    const name = /^\/rest\/v1\/rpc\/((?:admin|ext)_[a-z_]+)$/.exec(pathname)?.[1];
    if (name === undefined) return this.send(response, 404, {});
    if (!this.isSetUp) return this.send(response, 404, { code: "PGRST202", message: "Could not find the function" });
    const caller = level === undefined ? { role: "anon" as const, ip: "198.51.100.1" } : { role: "authenticated" as const, userId: ADMIN, aal: level };
    try {
      const rows = await this.db.as<{ answer: unknown }>(caller, `select public.${name}(${"payload" in body ? "$1::jsonb" : ""}) as answer`, "payload" in body ? [JSON.stringify(body.payload)] : []);
      this.calls.push(name);
      this.send(response, 200, rows[0]?.answer ?? null);
    } catch (error) {
      this.send(response, 400, { message: error instanceof Error ? error.message : String(error) });
    }
  }
}
