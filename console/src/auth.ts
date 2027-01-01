// Sign-in of a super admin: email and password, then the code of the authenticator. Supabase Auth checks both; the database
// refuses every console function without them. The tokens stay in memory, so closing the page signs out.

export interface ServiceSite {
  url: string;
  publishableKey: string;
}

export class SignInError extends Error {}

interface Session {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds. */
  expiresAt: number;
}

export type NextStep = { kind: "code"; factorId: string } | { kind: "enrol"; factorId: string; qrImage: string; secret: string };

const TIME_LIMIT_MS = 15_000;
/** A token is renewed a little before it ends, so that no call is refused on the way. */
const RENEW_BEFORE_MS = 60_000;

type Json = Record<string, unknown>;
const isRecord = (raw: unknown): raw is Json => typeof raw === "object" && raw !== null;
const textOf = (raw: unknown, name: string): string => {
  const value = isRecord(raw) ? raw[name] : undefined;
  if (typeof value !== "string" || value === "") throw new SignInError("The access service gave an answer that the console does not understand.");
  return value;
};

/** The documentation does not say whether the QR code comes as SVG or as an address of an image. */
export const qrImageOf = (code: string): string => (code.startsWith("data:image/") ? code : `data:image/svg+xml;utf8,${encodeURIComponent(code)}`);

export const isServiceUrl = (url: string): boolean => {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  return parsed !== undefined && (parsed.protocol === "https:" || (parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname)));
};

export class Auth {
  private readonly site: ServiceSite;
  private readonly now: () => number;
  private session: Session | undefined;
  private renewing: Promise<void> | undefined;

  constructor(site: ServiceSite, now: () => number = Date.now) {
    if (!isServiceUrl(site.url)) throw new SignInError("The address of the service must start with https://.");
    if (/^sb_secret_|service_role/.test(site.publishableKey)) throw new SignInError("This is a secret key. Use the publishable key, and replace the secret key in Supabase if anyone else saw it.");
    this.site = site;
    this.now = now;
  }

  /** The first step. Says whether the authenticator has to be set up or only asked. */
  async signIn(email: string, password: string): Promise<NextStep> {
    this.keep(await this.call("POST", "token?grant_type=password", { email, password }, "The email or the password is not right."));
    const user = await this.call("GET", "user", undefined, "The account could not be read.");
    const factors = (isRecord(user) && Array.isArray(user.factors) ? user.factors : []).filter(isRecord).filter((factor) => factor.factor_type === "totp");
    const ready = factors.find((factor) => factor.status === "verified");
    if (ready !== undefined) return { kind: "code", factorId: textOf(ready, "id") };
    // Set up earlier, but never finished: its code cannot be shown again.
    for (const factor of factors) await this.call("DELETE", `factors/${textOf(factor, "id")}`, undefined, "The unfinished authenticator could not be removed.");
    const made = await this.call("POST", "factors", { factor_type: "totp", friendly_name: "Access console" }, "The authenticator could not be set up. Check in Supabase that TOTP is turned on.");
    const totp = isRecord(made) ? made.totp : undefined;
    return { kind: "enrol", factorId: textOf(made, "id"), qrImage: qrImageOf(textOf(totp, "qr_code")), secret: textOf(totp, "secret") };
  }

  async enterCode(factorId: string, code: string): Promise<void> {
    const challenge = await this.call("POST", `factors/${factorId}/challenge`, {}, "The authenticator could not be asked.");
    this.keep(await this.call("POST", `factors/${factorId}/verify`, { challenge_id: textOf(challenge, "id"), code: code.replace(/\s/g, "") }, "The code is not right. Wait for the next one and try again."));
  }

  async signOut(): Promise<void> {
    try {
      if (this.session !== undefined) await this.call("POST", "logout?scope=local", undefined, "");
    } catch {
      // The tokens go anyway, and the service ends them by itself.
    } finally {
      this.session = undefined;
    }
  }

  /** For a call of the database. */
  async headers(): Promise<Record<string, string>> {
    if (this.session === undefined) throw new SignInError("You are signed out. Sign in again.");
    if (this.session.expiresAt - this.now() < RENEW_BEFORE_MS) await (this.renewing ??= this.renew().finally(() => (this.renewing = undefined)));
    return { apikey: this.site.publishableKey, authorization: `Bearer ${this.session.accessToken}` };
  }

  private async renew(): Promise<void> {
    try {
      this.keep(await this.call("POST", "token?grant_type=refresh_token", { refresh_token: this.session?.refreshToken }, "You are signed out. Sign in again."));
    } catch (error) {
      // No answer: the old token may still work for a moment, and the next call tries again.
      if (error instanceof SignInError) this.session = undefined;
      throw error;
    }
  }

  private keep(raw: unknown): void {
    const seconds = isRecord(raw) && typeof raw.expires_in === "number" ? raw.expires_in : 0;
    this.session = { accessToken: textOf(raw, "access_token"), refreshToken: textOf(raw, "refresh_token"), expiresAt: this.now() + seconds * 1_000 };
  }

  private async call(method: string, path: string, body: object | undefined, refused: string): Promise<unknown> {
    const response = await fetch(new URL(`/auth/v1/${path}`, this.site.url), {
      method,
      headers: {
        apikey: this.site.publishableKey,
        ...(this.session === undefined || path.startsWith("token") ? {} : { authorization: `Bearer ${this.session.accessToken}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    }).catch((error: unknown) => {
      throw new Error("The access service could not be reached. Check your network connection and the address.", { cause: error });
    });
    if (response.status === 429) throw new Error("Too many tries. Wait a few minutes, then try again.");
    if (response.status >= 500) throw new Error(`The access service has a problem (${response.status}). Try again later.`);
    if (!response.ok) throw new SignInError(refused);
    const text = await response.text();
    return text === "" ? undefined : (JSON.parse(text) as unknown);
  }
}
