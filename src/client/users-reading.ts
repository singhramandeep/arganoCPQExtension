// Asks CPQ for everything the step Get Users and Groups stores. Nothing is saved here.
// An error says what could not be read, without the login name of a company or a user.

import { HOST_COMPANY } from "../shared/cpq-users.ts";
import type { CpqCompany, CpqGroup, CpqUser } from "../shared/cpq-users.ts";
import type { CompanyList } from "../shared/users-step.ts";
import { AccessRefusedError } from "./access-gate.ts";
import { CpqHttpError, fetchCompanies, fetchGroups, fetchHostCompany, fetchMissingMemberships, fetchUsers } from "./cpq-api.ts";
import type { CpqEnvRef } from "./cpq-api.ts";
import type { Asking } from "./environment-fetch.ts";

export interface UsersReading extends Asking {
  env: CpqEnvRef;
  password: string;
}

/** These say something about the site or the password, not about the list of companies. */
const NOT_ABOUT_THE_LIST = new Set([401, 407, 429, 502, 503, 504]);

/** Runs one request. `what` is for the message: what was asked, and for 403 what the login may not read. */
async function asking<T>({ signal }: UsersReading, what: string, kind: "users" | "groups", run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (signal.aborted || error instanceof AccessRefusedError) throw error;
    if (error instanceof CpqHttpError && error.status === 403) throw new Error(`This CPQ login may not read ${kind} (HTTP 403, for ${what})`);
    throw new Error(`${what[0].toUpperCase()}${what.slice(1)} could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The companies of the site. When CPQ does not list them for this login, only the own site, and the status that CPQ gave. */
export async function listCompanies(reading: UsersReading): Promise<CompanyList> {
  const { env, password, signal } = reading;
  return asking(reading, "the companies", "users", async () => {
    try {
      return { ...(await fetchCompanies(env, password, signal)), refusedWith: null };
    } catch (error) {
      if (!(error instanceof CpqHttpError) || NOT_ABOUT_THE_LIST.has(error.status)) throw error;
      const host = await fetchHostCompany(env, password, signal);
      return { companies: [{ login: HOST_COMPANY, name: host?.name ?? null, isHost: true }], hostLogin: host?.login ?? null, refusedWith: error.status };
    }
  });
}

/** The users of the companies with their groups, and all groups of the site. */
export async function readPeople(reading: UsersReading, companies: readonly CpqCompany[], site: { hostLogin: string | null; everyCompany: boolean }): Promise<{ users: CpqUser[]; groups: CpqGroup[] }> {
  const { env, password, signal, report } = reading;
  const users: CpqUser[] = [];
  for (const [index, { login }] of companies.entries()) {
    signal.throwIfAborted();
    const position = `${index + 1} of ${companies.length}`;
    report(`Users of company ${position}`);
    const what = login === HOST_COMPANY ? "the users of the own site" : `the users of a partner organization (company ${position})`;
    users.push(...(await asking(reading, what, "users", () => fetchUsers(env, password, login, signal))));
  }
  report("User groups");
  const groups = await asking(reading, "the user groups", "groups", () => fetchGroups(env, password, site.hostLogin, signal));
  report("Members of the groups");
  const linked = await asking(reading, "the members of the user groups", "groups", () => fetchMissingMemberships(env, password, { users, groups, everyCompany: site.everyCompany }, signal));
  return { users: linked, groups };
}
