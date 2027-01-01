// The calls of the console functions in the database. Every one of them is refused there without a super admin and the authenticator.

import { SignInError, type Auth, type ServiceSite } from "./auth.ts";
import type { Dashboard } from "./figures.ts";
import type { ConsoleData, DayRow, EventRow, InboxRecord, LogRow, PersonRecord, StateRecord } from "./model.ts";

const TIME_LIMIT_MS = 30_000;
const NOT_SET_UP = "You are signed in, but the setup of the database is not finished. Run: npm run service:setup. Then reload this page.";

/** What the database says, in words. Its own text is never a text of a user. */
const PROBLEMS: readonly (readonly [part: string, text: string])[] = [
  ["not_super_admin", "You are signed in, but this account is not a super admin. Run: npm run service:setup, with this email. Then reload this page."],
  // The Data API does not know the function.
  ["PGRST202", NOT_SET_UP],
  ["authenticator_needed", "Sign in again and enter the code of your authenticator."],
  ["only_computer", "This person has only one computer, so there is nothing to split off."],
  ["not_found", "This was changed or deleted in the meantime. The page now shows the current state."],
  ["too_many", "There are too many. At most 100 rules for one target and 50 switches can be saved."],
  ["groups_name", "A group with this name exists already."],
  ["rules_host", "This is not a site address. Enter only the host, for example acme.bigmachines.com."],
  ["sites_host", "This is not a site address. Enter only the host, for example acme.bigmachines.com."],
  ["sites_customer", "The name of a customer has at most 200 characters."],
  ["messages_fit", "The message is too long. A title has at most 100 characters and a text 2,000."],
  ["switches_fit", "The reason is too long. Use at most 200 characters."],
  ["minimum_version", "A version has three numbers, for example 0.1.129."],
  ["_version_check", "A version has three numbers, for example 0.1.129."],
];

export class Api {
  private readonly site: ServiceSite;
  private readonly auth: Auth;

  constructor(site: ServiceSite, auth: Auth) {
    this.site = site;
    this.auth = auth;
  }

  async data(): Promise<ConsoleData> {
    const [people, state, inbox] = await Promise.all([this.call<PersonRecord[]>("admin_people"), this.call<StateRecord>("admin_state"), this.call<InboxRecord>("admin_inbox")]);
    return { people, state, inbox };
  }

  dashboard = (period: { from: string; to: string; step: "day" | "week"; customer: string | null }): Promise<Dashboard> => this.call("admin_dashboard", period);
  days = (from: string, to: string): Promise<DayRow[]> => this.call("admin_days", { from, to });
  events = (filter: object): Promise<EventRow[]> => this.call("admin_events", filter);
  log = (before: number | null): Promise<LogRow[]> => this.call("admin_change_log", { before });
  /** One of the changing functions; the database writes it to the change log. */
  change = (name: string, payload: object): Promise<unknown> => this.call(name, payload);

  private async call<T>(name: string, payload?: object): Promise<T> {
    const response = await fetch(new URL(`/rest/v1/rpc/${name}`, this.site.url), {
      method: "POST",
      headers: { ...(await this.auth.headers()), "content-type": "application/json" },
      body: JSON.stringify(payload === undefined ? {} : { payload }),
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    }).catch((error: unknown) => {
      if (error instanceof SignInError) throw error;
      throw new Error("The access service could not be reached. Check your network connection.", { cause: error });
    });
    const text = await response.text();
    if (response.ok) return (text === "" ? undefined : JSON.parse(text)) as T;
    if (response.status === 401) throw new SignInError("You are signed out. Sign in again.");
    if (response.status === 404 && !text.includes("PGRST202")) throw new Error("There is no access service at this address. Check the project URL.");
    const known = PROBLEMS.find(([part]) => text.includes(part));
    throw new Error(known?.[1] ?? `The access service refused this (${response.status}). Check what you entered.`);
  }
}
