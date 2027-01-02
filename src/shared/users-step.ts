// The step Get Users and Groups: which companies it reads, and its words. Nothing here calls CPQ or shows anything.

import { counted } from "./counted.ts";
import { companiesOf, HOST_COMPANY } from "./cpq-users.ts";
import type { CpqCompany, UsersAndGroups } from "./cpq-users.ts";
import { hasChanges, OTHER_LOGIN_WARNING, totalsLine } from "./user-changes.ts";
import type { UserChanges } from "./user-changes.ts";

export interface CompanyList {
  /** The own site first. Only the own site when CPQ did not list them. */
  companies: CpqCompany[];
  /** The real login of the own site; null when it is not known. */
  hostLogin: string | null;
  /** The HTTP status when CPQ cannot list the companies for this login; then the user types them. */
  refusedWith: number | null;
}

/** The own site, and the login names that the user typed. */
export function typedCompanies(text: string): string[] {
  const names = text.split(/[,;]/).map((name) => name.trim());
  return [...new Set([HOST_COMPANY, ...names.filter((name) => name !== "")])];
}

/** The chosen companies as they are now. `everyCompany`: all companies of the site are read. */
export function companiesToRead({ companies, hostLogin, refusedWith }: CompanyList, chosen: readonly string[]): { companies: CpqCompany[]; everyCompany: boolean } {
  if (refusedWith !== null) {
    const typed = chosen.map((login) => ({ login, name: null }));
    const host = hostLogin === null ? null : { login: hostLogin, name: companies[0]?.name ?? null };
    return { companies: companiesOf(typed, host), everyCompany: false };
  }
  const wanted = companies.filter(({ login }) => chosen.includes(login));
  if (wanted.length === 0) throw new Error("None of the companies of the last time is on CPQ now. Run this step by itself to choose the companies again.");
  return { companies: wanted, everyCompany: wanted.length === companies.length };
}

/** What the user reads after a fetch. Numbers only: no name, login or email. */
export function fetchedMessage(label: string, { users, groups }: UsersAndGroups, changes: UserChanges | null, isOtherSite: boolean): string {
  const got = `Got ${counted(users.length, "user")} and ${counted(groups.length, "user group")} of ${label}.`;
  if (isOtherSite) return `${got} The address of the site is not the one of the last fetch, so nothing was compared and the earlier changes were removed.`;
  if (changes === null) return got;
  const warning = changes.isOtherLogin && hasChanges(changes) ? `${OTHER_LOGIN_WARNING} ` : "";
  return `${got} ${warning}${totalsLine(changes)}.`;
}
