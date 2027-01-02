// Answers ticket 1 of specs/users-and-groups on a real non-production site: how do the calls that read users and groups work?
// Only GET requests. The report has field names, JSON types, counts, HTTP statuses, and the codes of status and type with their
// words. It has no names, logins, emails, company or group names, or addresses.
//
//   node --use-system-ca scripts/users-facts.ts [path of the report]
import { pathToFileURL } from "node:url";
import { fetchAllPages } from "../src/client/cpq-api.ts";
import type { PaginatedResponse } from "../src/client/cpq-api.ts";
import { isRecord } from "../src/shared/environments.ts";
import type { Environment } from "../src/shared/environments.ts";
import { ask, askHidden } from "./cpq-facts.ts";
import { codeLines, codeText, countLines, itemsOf, jsonType, shapeLines } from "./site-facts/privacy.ts";
import type { Json } from "./site-facts/privacy.ts";
import { chooseNonProduction, groupUsersPath, isOk, outcome, reportPath, reportTo, Site, StopError, userPath } from "./site-facts/site.ts";
import type { Answer } from "./site-facts/site.ts";

export interface Login {
  username: string;
  password: string;
}

interface Users {
  items: Json[];
  /** What is added to the address of a list of users, in the form that works on this site. */
  query: string;
}

/** Decision 6 of the spec. */
const USER_FIELDS = "login,firstName,lastName,email,jobTitle,company,type,status,isUserAdminPermEnabled,isAccessAdminPermEnabled,isApplicationAdminPermEnabled,isProxyPermEnabled,enabledForSso,externalSsoId,isWebServicesOnly,language,currency,timeZone,numberFormat,dateFormat,units,dateAdded,dateModified,lastLogin".split(",");
const EXPANDED = ["groups", "accessPermissions"] as const;
const HOST_USERS = "/companies/_host/users";
const PARTNERS_AT_MOST = 5;
const GROUPS_AT_MOST = 3;

const yes = (isTrue: boolean): string => (isTrue ? "yes" : "NO");
const fieldsOf = (items: readonly Json[]): Set<string> => new Set(items.flatMap((item) => Object.keys(item)).filter((field) => field !== "links"));
const idsOf = (items: readonly Json[], field: string): string => JSON.stringify(items.map((item) => String(item[field])).sort());

function sayFields(site: Site, values: readonly unknown[]): void {
  site.say("  fields, with how often each was there:");
  shapeLines(values, site.personal).forEach((line) => site.say(`  - ${line}`));
}

/** What the answer says about its own pages. */
function sayPage(site: Site, what: string, answer: Answer): void {
  const page = isRecord(answer.body) ? answer.body : {};
  const number = (field: string): string => (typeof page[field] === "number" || typeof page[field] === "boolean" ? String(page[field]) : page[field] === undefined ? "not sent" : jsonType(page[field]));
  const numbers = isOk(answer) ? `; items ${itemsOf(answer.body)?.length ?? "not a list"}, ${["count", "limit", "offset", "hasMore", "totalResults"].map((field) => `${field} ${number(field)}`).join(", ")}` : "";
  site.say(`- ${what}: ${outcome(answer)}${numbers}`);
}

async function readCompanies(site: Site): Promise<string[]> {
  site.say("\n## Companies\n");
  const answer = await site.get("/companies?limit=1000&totalResults=true");
  sayPage(site, "companies", answer);
  const host = await site.get("/companies/_host");
  const hostLogin = isRecord(host.body) ? host.body.login : undefined;
  site.say(`- the own company as \`_host\`: ${outcome(host)}`);
  const companies = itemsOf(answer.body);
  if (companies === null) {
    site.say("- partner organizations: cannot be told");
    return [];
  }
  const partners = companies.filter(({ login }) => typeof login === "string" && login !== "_host" && login !== hostLogin).map(({ login }) => String(login));
  site.say(`- partner organizations: ${hostLogin === undefined && companies.length > 0 ? "cannot be told from the own company; all but `_host` count: " : ""}${partners.length}`);
  site.say(`- the own company is in the list with the login \`_host\`: ${yes(companies.some(({ login }) => login === "_host"))}, with another login: ${yes(companies.some(({ login }) => login === hostLogin && login !== "_host"))}`);
  for (const field of ["supportedLanguages", "supportedCurrencies"]) site.say(`- ${field} in the list: ${companies.filter((company) => itemsOf(company[field]) !== null).length} companies`);
  sayFields(site, companies);
  return partners;
}

/** Whether the lists inside the users were sent, and not only links to them. */
function sayExpanded(site: Site, items: readonly Json[]): void {
  for (const field of EXPANDED) site.say(`  ${field} as a list: ${items.filter((item) => itemsOf(item[field]) !== null).length} of ${items.length} users`);
}

async function tryQuery(site: Site, what: string, query: string): Promise<Json[] | null> {
  const answer = await site.get(`${HOST_USERS}?limit=5&totalResults=true${query}`);
  sayPage(site, what, answer);
  const items = isOk(answer) ? itemsOf(answer.body) : null;
  if (items !== null) sayExpanded(site, items);
  return items;
}

async function readQueries(site: Site): Promise<string> {
  site.say("\n## Users of the own site: `fields` and `expand`\n");
  const [fields, expand] = [`&fields=${USER_FIELDS.join(",")}`, `&expand=${EXPANDED.join(",")}`];
  const plain = await tryQuery(site, "without both", "");
  await tryQuery(site, "only `fields`", fields);
  const expanded = await tryQuery(site, "only `expand`", expand);
  const both = await tryQuery(site, "`fields` and `expand`", fields + expand);
  const named = await tryQuery(site, "`fields` with groups and accessPermissions in it, and `expand`", `${fields},${EXPANDED.join(",")}${expand}`);
  const works = (items: Json[] | null): boolean => items !== null && items.length > 0 && EXPANDED.every((field) => items.some((item) => itemsOf(item[field]) !== null));
  site.say(`- \`fields\` and \`expand\` together: ${yes(works(both))}, with the two lists named in \`fields\` as well: ${yes(works(named))}`);
  const sent = fieldsOf(both ?? []);
  if (both === null || both.length === 0) site.say("- which fields are sent cannot be told");
  else site.say(`- asked for but not sent: ${USER_FIELDS.filter((field) => !sent.has(field)).join(", ") || "none"}`);
  const extra = [...sent].filter((field) => !USER_FIELDS.includes(field) && !EXPANDED.some((one) => one === field));
  site.say(`- sent but not asked for: ${shapeLines(extra.map((field) => ({ [field]: null })), site.personal).map((line) => line.split(":")[0]).join(", ") || "none"}`);
  if (plain !== null) sayFields(site, plain);
  if (works(both)) return fields + expand;
  if (works(named)) return `${fields},${EXPANDED.join(",")}${expand}`;
  return works(expanded) ? expand : plain === null ? fields : "";
}

/** All pages, or null after the first one that fails. */
async function allPages(site: Site, what: string, address: string): Promise<Json[] | null> {
  const pages: Answer[] = [];
  try {
    const items = await fetchAllPages(async (offset, limit) => {
      const answer = await site.get(`${address}${address.includes("?") ? "&" : "?"}limit=${limit}&offset=${offset}&totalResults=true`);
      pages.push(answer);
      if (!isOk(answer) || itemsOf(answer.body) === null) throw new Error("This page is not a list.");
      return answer.body as PaginatedResponse<Json>;
    });
    sayPage(site, `${what}, limit=1000`, pages[0]);
    site.say(`  pages: ${pages.length}, items in all of them: ${items.length}`);
    return items.filter(isRecord);
  } catch (error) {
    if (error instanceof StopError) throw error;
    const last = pages.at(-1);
    site.say(`- ${what}, limit=1000, page ${pages.length}: ${last === undefined ? "no answer" : isOk(last) ? "not a list" : outcome(last)}`);
    return null;
  }
}

async function readPaging(site: Site, all: readonly Json[]): Promise<void> {
  const first = await site.get(`${HOST_USERS}?limit=2&offset=0&totalResults=true`);
  const second = await site.get(`${HOST_USERS}?limit=2&offset=2&totalResults=true`);
  sayPage(site, "limit=2, first page", first);
  sayPage(site, "limit=2, second page", second);
  const [one, two] = [first, second].map(({ body }) => (itemsOf(body) ?? []).map(({ login }) => login));
  const page = isRecord(first.body) ? first.body : {};
  const isRight = one.length === 2 && page.hasMore === all.length > 2 && !two.some((login) => one.includes(login));
  site.say(`- paging with limit=2: ${all.length < 3 ? "cannot be told, the site has fewer than 3 users" : yes(isRight && two.length > 0)}`);
  site.say(`- totalResults: ${page.totalResults === undefined ? "not sent" : `${yes(page.totalResults === all.length)}, the ${page.totalResults === all.length ? "same as" : "number differs from"} the users that came in`}`);
  site.say(`- users that came in twice: ${all.length - new Set(all.map(({ login }) => login)).size}`);
}

function sayCodes(site: Site, items: readonly Json[]): void {
  for (const field of ["status", "type"] as const) {
    site.say(`- ${field}, every code and word:`);
    codeLines(items, field).forEach((line) => site.say(`  - ${line}`));
  }
}

async function readUsers(site: Site, query: string): Promise<Users | null> {
  site.say("\n## All users of the own site\n");
  const items = await allPages(site, "users", query === "" ? HOST_USERS : `${HOST_USERS}?${query.slice(1)}`);
  if (items === null) return null;
  await readPaging(site, items);
  sayCodes(site, items);
  const permissions = items.flatMap((item) => itemsOf(item.accessPermissions) ?? []);
  site.say(`- types of access permissions: ${countLines(permissions.map(({ type }) => codeText(type))).join(", ") || "none"}`);
  site.say(`- without lastLogin: ${items.filter(({ lastLogin }) => lastLogin === undefined || lastLogin === null || lastLogin === "").length} of ${items.length}`);
  sayFields(site, items);
  return { items, query };
}

async function readPartners(site: Site, partners: readonly string[], own: Users | null): Promise<void> {
  site.say("\n## Users of partner organizations\n");
  if (partners.length === 0) site.say("- cannot be told: no partner organization was found");
  for (const [i, company] of partners.slice(0, PARTNERS_AT_MOST).entries()) {
    const users = await allPages(site, `partner ${i + 1}`, `/companies/${encodeURIComponent(company)}/users${own === null ? "" : own.query.replace("&", "?")}`);
    if (users === null || users.length === 0) continue;
    const [here, there] = [fieldsOf(users), fieldsOf(own?.items ?? [])];
    const missing = [...there].filter((field) => !here.has(field));
    site.say(`  the same fields as users of the own site: ${yes(missing.length === 0)}${missing.length === 0 ? "" : `, ${missing.length} are never there`}`);
    sayExpanded(site, users);
    sayCodes(site, users);
    sayFields(site, users);
  }
}

async function readGroups(site: Site): Promise<Json[]> {
  site.say("\n## Groups\n");
  const groups = await allPages(site, "groups", "/groups");
  const withUsers = await site.get("/groups?limit=2&expand=users");
  sayPage(site, "groups with `expand=users`", withUsers);
  site.say(`  users as a list: ${(itemsOf(withUsers.body) ?? []).filter(({ users }) => itemsOf(users) !== null).length}`);
  if (groups === null) return [];
  sayCodes(site, groups);
  site.say(`- readOnly: ${countLines(groups.map(({ readOnly }) => (typeof readOnly === "boolean" ? String(readOnly) : jsonType(readOnly)))).join(", ") || "none"}`);
  site.say(`- groups whose company has the loginName \`_host\`: ${groups.filter(({ company }) => isRecord(company) && company.loginName === "_host").length} of ${groups.length}`);
  sayFields(site, groups);
  return groups;
}

const companyOf = ({ company }: Json): string => (isRecord(company) && typeof company.loginName === "string" ? company.loginName : "_host");

function segmentsIn(items: readonly Json[], depth = 1): { depth: number; segment: Json }[] {
  return items.flatMap((segment) => [{ depth, segment }, ...segmentsIn(itemsOf(segment.segments) ?? [], depth + 1)]);
}

async function readSegments(site: Site, groups: readonly Json[]): Promise<void> {
  site.say("\n## Access segments of a group\n");
  if (groups.length === 0) site.say("- cannot be told: no group was read");
  for (const [i, group] of groups.slice(0, GROUPS_AT_MOST).entries()) {
    const address = groupUsersPath(companyOf(group), String(group.variableName)).replace(/users$/, "segments");
    for (const query of ["", "?uiMetadata=true"]) {
      const answer = await site.get(address + query);
      const top = itemsOf(answer.body) ?? [];
      const all = segmentsIn(top);
      site.say(`- group ${i + 1}${query === "" ? "" : " with uiMetadata"}: ${outcome(answer)}; ${top.length} at the top, ${all.length} in all, ${Math.max(0, ...all.map(({ depth }) => depth))} levels`);
      if (query !== "") site.say(`  status: ${countLines(all.map(({ segment }) => codeText(segment.status))).join(", ") || "none"}`);
      if (i === 0) sayFields(site, top);
    }
  }
}

async function readFallbacks(site: Site, users: Users | null, groups: readonly Json[]): Promise<void> {
  site.say("\n## The calls that are used when `expand=groups` does not work\n");
  const own = users?.items ?? [];
  const member = own.find(({ groups: list }) => (itemsOf(list)?.length ?? 0) > 0) ?? own[0];
  const expanded = itemsOf(member?.groups);
  const group = groups.find(({ variableName }) => variableName === expanded?.[0]?.variableName) ?? groups[0];
  const compare = (found: Json[] | null, known: Json[] | null, field: string): string => (known === null ? "cannot be told" : yes(idsOf(found ?? [], field) === idsOf(known, field)));
  if (group !== undefined) {
    const answer = await site.get(`${groupUsersPath(companyOf(group), String(group.variableName))}?limit=1000`);
    const ownLogins = new Set(own.map(({ login }) => login));
    const known = own.some(({ groups: list }) => itemsOf(list) !== null) ? own.filter(({ groups: list }) => itemsOf(list)?.some(({ variableName }) => variableName === group.variableName)) : null;
    // Members of partner organizations are not in the list of the own site, so they are left out of the comparison.
    const found = itemsOf(answer.body)?.filter(({ login }) => ownLogins.has(login)) ?? null;
    site.say(`- users of a group: ${outcome(answer)}; the same as with \`expand=groups\`: ${compare(found, known, "login")}`);
    sayFields(site, itemsOf(answer.body) ?? []);
  }
  if (member === undefined) return;
  const answer = await site.get(`${userPath("_host", String(member.login))}/groups`);
  site.say(`- groups of a user: ${outcome(answer)}; the same as with \`expand=groups\`: ${compare(itemsOf(answer.body), expanded, "variableName")}`);
  sayFields(site, itemsOf(answer.body) ?? []);
}

async function readDetail(site: Site, users: Users | null): Promise<void> {
  site.say("\n## Show All Details of one user\n");
  const first = users?.items[0];
  if (first === undefined) return site.say("- cannot be told: no user was read");
  const answer = await site.get(userPath("_host", String(first.login)));
  site.say(`- details of one user: ${outcome(answer)}`);
  sayFields(site, [answer.body]);
  const expanded = await site.get(`${userPath("_host", String(first.login))}?expand=${EXPANDED.join(",")}`);
  site.say(`- details with \`expand\`: ${outcome(expanded)}`);
  sayExpanded(site, [expanded.body].filter(isRecord));
}

async function readWithoutRights(env: Environment, login: Login, say: (line: string) => void, known: Site): Promise<void> {
  say("\n## A login without the rights\n");
  const site = new Site({ ...env, username: login.username }, login.password, say);
  const group = itemsOf((await known.get("/groups?limit=1")).body)?.[0];
  const calls: [string, string][] = [["users", `${HOST_USERS}?limit=1`], ["groups", "/groups?limit=1"], ["companies", "/companies?limit=1"], ["its own details", userPath("_host", login.username)]];
  if (group !== undefined) calls.push(["segments", groupUsersPath(companyOf(group), String(group.variableName)).replace(/users$/, "segments")]);
  for (const [what, path] of calls) sayPage(site, what, await site.get(path));
}

export async function run(env: Environment, password: string, say: (line: string) => void, withoutRights: Login | null = null): Promise<void> {
  if (env.type !== "non-prod") throw new Error("Use a non-production environment. Nothing was sent.");
  const site = new Site(env, password, say);
  try {
    site.say(`Platform: ${env.platform ?? "standalone"}`);
    const partners = await readCompanies(site);
    const users = await readUsers(site, await readQueries(site));
    await readPartners(site, partners, users);
    const groups = await readGroups(site);
    await readSegments(site, groups);
    await readFallbacks(site, users, groups);
    await readDetail(site, users);
    if (withoutRights !== null) await readWithoutRights(env, withoutRights, say, site);
    else site.say("\nThe answer for a login without the rights was not tried, unless there is an HTTP 403 above.");
    site.say("\nDone. This report has no names, logins, emails or addresses.");
  } catch (error) {
    if (!(error instanceof StopError)) throw error;
    site.say(`\nStopped: ${error.message}`);
  }
}

async function askWithoutRights(env: Environment): Promise<Login | null> {
  if (env.platform === "fusion") return null;
  const username = (await ask("Login of a user without rights for users and groups, to see what CPQ answers (Enter: none): ")).trim();
  return username === "" ? null : { username, password: await askHidden("Its password (not shown): ") };
}

async function main(): Promise<void> {
  const path = reportPath(process.argv[2], "facts-read.md");
  const { label, env } = await chooseNonProduction();
  const password = await askHidden(`Password of ${label} (not shown): `);
  const withoutRights = await askWithoutRights(env);
  // What was typed and shown above stays out of the part that is pasted.
  console.log("\n----- copy from here -----");
  await run(env, password, reportTo(path, "Reading users and groups"), withoutRights);
  console.log(`----- to here -----\nThe report is in ${path}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "The script failed.");
    process.exitCode = 1;
  });
}
