// The console in the browser: keeps the state, calls the service and draws the page again after each step. It runs on the
// computer of the super admin and holds no secret; the database checks every call.

import { SERVICE_ADDRESS } from "../../src/shared/service-address.ts";
import { parseHost, PERMISSIONS, type AccessLevel, type PermissionId } from "../../src/shared/service-contract.ts";
import { Api } from "./api.ts";
import { Auth, SignInError, type NextStep, type ServiceSite } from "./auth.ts";
import { html } from "./html.ts";
import { browserStore } from "./session-store.ts";
import {
  audienceOf, daysCsv, eventsCsv, EVERYONE, isInRange, isOlder, isVersion, peopleWithOtherAccess, peopleWithOtherLimit, peopleWithVersion, personTitle, targetName, withLimit, withRule,
  type ConsoleData, type EventRow, type LimitRecord, type RuleRecord, type Target,
} from "./model.ts";
import { consolePage, PAGES, signInPage, targetOfKey, type Filter, type PageId, type View } from "./pages.ts";

/** Put in by scripts/console.mjs, from package.json. */
declare const ACTION_TITLES: Record<string, string>;

const DAY_MS = 24 * 60 * 60_000;
const EVENTS_IN_ONE_CALL = 500;
const CHANGES_IN_ONE_CALL = 100;
const MAX_CSV_CALLS = 100;
const SITE = "access-console-site";
const EMAIL = "access-console-email";

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

const root = document.querySelector("#app") as HTMLElement;
let site: ServiceSite | null = SERVICE_ADDRESS ?? savedSite();
let auth: Auth | undefined;
let api: Api | undefined;
let step: NextStep | null = null;
let view: View | undefined;
let isBusy = false;

function savedSite(): ServiceSite | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SITE) ?? "null") as ServiceSite | null;
    return typeof raw?.url === "string" && typeof raw.publishableKey === "string" ? raw : null;
  } catch {
    return null;
  }
}

function draw(problem = "", notice: { text: string; isError: boolean } | null = null): void {
  const focused = document.activeElement?.id;
  root.innerHTML = (view === undefined ? signInPage(step, site, problem, localStorage.getItem(EMAIL) ?? "") : consolePage(view, notice)).text;
  if (focused !== undefined && focused !== "") document.getElementById(focused)?.focus();
}

const signOut = async (problem = ""): Promise<void> => {
  const last = auth;
  [auth, api, step, view] = [undefined, undefined, null, undefined];
  draw(problem);
  await last?.signOut();
};

function current(): { api: Api; view: View } {
  if (api === undefined || view === undefined) throw new SignInError("You are signed out. Sign in again.");
  return { api, view };
}

const startFilter = (): Filter => ({ from: dayOf(Date.now() - 6 * DAY_MS), to: dayOf(Date.now()), personId: "", host: "", result: "", type: "" });
const queryOf = ({ from, to, personId, host, result, type }: Filter): object => ({
  from: `${from}T00:00:00.000Z`, to: `${to}T23:59:59.999Z`, personId: personId || null, host: host || null, result: result || null, type: type || null,
});

/** Reads what the page shows. */
async function load(change: Partial<View> = {}): Promise<void> {
  if (api === undefined) return;
  const now = Date.now();
  const before: View = view ?? { page: "overview", data: { people: [], state: { settings: { accessForNew: "readWrite", minimumVersion: null }, groups: [], rules: [], limits: [], used: [], switches: [], messages: [], hosts: [] } }, titles: ACTION_TITLES, now, days: [], events: [], hasMore: false, filter: startFilter(), search: "", personId: null, cell: null, log: [] };
  const next: View = { ...before, ...change, now, days: [], events: [], log: [], hasMore: false };
  const { page, filter } = next;
  const isActivity = page === "activity";
  const [data, days, events, log] = await Promise.all([
    api.data(),
    isActivity ? api.days(filter.from, filter.to) : page === "overview" || page === "people" ? api.days(dayOf(now - 13 * DAY_MS), dayOf(now)) : [],
    isActivity ? api.events(queryOf(filter)) : page === "overview" ? api.events(queryOf({ ...startFilter(), result: "refused" })) : [],
    page === "log" ? api.log(null) : [],
  ]);
  view = { ...next, data, days, events, log, hasMore: isActivity ? events.length === EVENTS_IN_ONE_CALL : log.length === CHANGES_IN_ONE_CALL };
}

/** One step at a time; a second click while one runs does nothing. */
async function run(work: () => Promise<string | void>): Promise<void> {
  if (isBusy) return;
  isBusy = true;
  root.setAttribute("aria-busy", "true");
  try {
    const text = await work();
    draw("", typeof text === "string" ? { text, isError: false } : null);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (error instanceof SignInError && view !== undefined) await signOut(text);
    else draw(text, { text, isError: true });
  } finally {
    isBusy = false;
    root.removeAttribute("aria-busy");
  }
}

/** Changes something, then shows the state of the database. */
async function change(name: string, payload: object, done: string, next: Partial<View> = {}): Promise<string> {
  try {
    await current().api.change(name, payload);
  } catch (error) {
    if (!(error instanceof SignInError)) await load().catch(() => undefined);
    throw error;
  }
  await load(next);
  return done;
}

const people = (count: number, all: number): string => `${count} of ${all} ${all === 1 ? "person" : "people"}`;
const isSure = (text: string): boolean => window.confirm(text);

function save(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function allEvents(): Promise<EventRow[]> {
  const { api: calls, view: { filter } } = current();
  const all: EventRow[] = [];
  for (let call = 0; call < MAX_CSV_CALLS; call += 1) {
    const last = all.at(-1)?.event;
    const rows = await calls.events({ ...queryOf(filter), before: last === undefined ? null : { at: last.at, id: last.id } });
    all.push(...rows);
    if (rows.length < EVENTS_IN_ONE_CALL) return all;
  }
  throw new Error(`These are more than ${(MAX_CSV_CALLS * EVENTS_IN_ONE_CALL).toLocaleString("en-US")} entries. Choose fewer days, then save again.`);
}

type Data = Readonly<Record<string, string | undefined>>;

const BUTTONS: Readonly<Record<string, (data: Data) => Promise<string | void>>> = {
  signOut: () => signOut(),
  otherService: async () => {
    localStorage.removeItem(SITE);
    browserStore.write(null);
    site = SERVICE_ADDRESS;
  },
  reload: () => load(),
  page: async ({ page }) => {
    if (page !== undefined && page in PAGES) await load({ page: page as PageId, personId: null, cell: null, search: "" });
    queueMicrotask(() => document.querySelector("h1")?.focus());
  },
  openPerson: ({ id }) => load({ page: "people", personId: id ?? null }),
  allPeople: () => load({ personId: null }),
  activityOf: ({ id }) => load({ page: "activity", filter: { ...startFilter(), personId: id ?? "" } }),
  accessOf: async ({ id }) => load({ page: "environments", search: "", cell: { target: { who: "person", id: id ?? null }, host: null } }),
  review: async ({ id }) => {
    const person = current().view.data.people.find((one) => one.id === id);
    return change("admin_set_person", { id, groupId: person?.groupId ?? null, reviewed: true }, "Marked as reviewed.");
  },
  answerKey: async ({ id, same }) => {
    const isSame = same === "yes";
    const question = isSame ? "Is it the same computer, for example after a new installation? It then also sees the earlier activity of this person." : "Is it another computer? It then becomes a person of its own, with the same rules and group.";
    return isSure(question) ? change("admin_answer_different_key", { installationId: id, isSame }, isSame ? "The new key is confirmed." : "The computer is a person of its own now.") : undefined;
  },
  split: async ({ id, name }) => (isSure(`Make ${name} a person of its own? Its activity goes with it. The new person gets the same rules, limits and group.`) ? change("admin_split_computer", { computerId: id }, "The computer is a person of its own now.") : undefined),
  deleteGroup: async ({ id, name }) => {
    const { data } = current().view;
    const count = audienceOf(data, { who: "group", id: id ?? null }).length;
    return isSure(`Delete the group ${name}? Its rules, its limit and its messages go too. This concerns ${people(count, data.people.length)}.`) ? change("admin_delete", { what: "group", id }, "The group is deleted.") : undefined;
  },
  deleteMessage: async ({ id, name }) => (isSure(`Delete the message “${name}”? It disappears for everyone.`) ? change("admin_delete", { what: "message", id }, "The message is deleted.") : undefined),
  deleteSwitch: async ({ id, name }) => (isSure(`Switch on again: ${name}?`) ? change("admin_delete", { what: "switch", id }, "The feature is on again.") : undefined),
  openCell: async ({ target, host }) => {
    const { view: now } = current();
    view = { ...now, cell: { target: targetOfKey(target ?? ""), host: host || null } };
    queueMicrotask(() => document.getElementById("editor")?.scrollIntoView({ block: "nearest" }));
  },
  closeCell: async () => {
    view = { ...current().view, cell: null };
  },
  csvDays: async () => {
    const { days, data, filter } = current().view;
    save(`activity-days-${filter.from}-${filter.to}.csv`, daysCsv(days.filter(({ personId }) => filter.personId === "" || personId === filter.personId), data.people));
  },
  csvEvents: async () => {
    const { data, filter, titles } = current().view;
    save(`activity-${filter.from}-${filter.to}.csv`, eventsCsv(await allEvents(), data.people, titles));
  },
  moreEvents: async () => {
    const { api: calls, view: now } = current();
    const last = now.events.at(-1)?.event;
    if (last === undefined) return;
    const more = await calls.events({ ...queryOf(now.filter), before: { at: last.at, id: last.id } });
    view = { ...now, events: [...now.events, ...more], hasMore: more.length === EVENTS_IN_ONE_CALL };
  },
  moreLog: async () => {
    const { api: calls, view: now } = current();
    const more = await calls.log(now.log.at(-1)?.id ?? null);
    view = { ...now, log: [...now.log, ...more], hasMore: more.length === CHANGES_IN_ONE_CALL };
  },
};

/** A change for everyone or a group says first how many people it concerns. */
function isSureFor(target: Target, count: number, data: ConsoleData): boolean {
  return target.who === "person" || isSure(`${targetName(data, target)}: this changes something for ${people(count, data.people.length)}. Save it?`);
}

async function saveRule(rule: RuleRecord): Promise<string | void> {
  const { data } = current().view;
  const count = peopleWithOtherAccess(data, withRule(data, rule));
  return isSureFor(rule, count, data) ? change("admin_set_rule", rule, "The access is saved. An open window uses it within a minute, and the next Save or Deploy at once.") : undefined;
}

const FORMS: Readonly<Record<string, (fields: (name: string) => string, data: Data) => Promise<string | void>>> = {
  signIn: async (field) => {
    const wanted = site ?? { url: field("url").replace(/\/+$/, ""), publishableKey: field("key") };
    auth = new Auth(wanted, Date.now, browserStore);
    step = await auth.signIn(field("email"), field("password"));
    localStorage.setItem(EMAIL, field("email"));
    if (SERVICE_ADDRESS === null) localStorage.setItem(SITE, JSON.stringify(wanted));
    site = wanted;
  },
  code: async (field) => {
    if (auth === undefined || step === null || site === null) return;
    await auth.enterCode(step.factorId, field("code"));
    api = new Api(site, auth);
    await load();
  },
  search: async (field) => {
    view = { ...current().view, search: field("search") };
  },
  filter: async (field) => {
    const filter: Filter = { from: field("from"), to: field("to"), personId: field("personId"), host: field("host"), result: field("result"), type: field("type") };
    if (filter.from > filter.to) throw new Error("The first day must not be after the last day.");
    await load({ filter });
  },
  person: async (field, { id }) => {
    const person = current().view.data.people.find((one) => one.id === id);
    return change("admin_set_person", { id, groupId: field("groupId") || null, reviewed: person?.reviewed ?? false }, "The group is saved.");
  },
  merge: async (field, { id }) => {
    const { data } = current().view;
    const [from, into] = [id, field("into")].map((one) => data.people.find((person) => person.id === one));
    if (from === undefined || into === undefined || !isSure(`Merge ${personTitle(from)} into ${personTitle(into)}? All computers and activity go to ${personTitle(into)}. The rules, limit and group of ${personTitle(from)} are deleted.`)) return;
    return change("admin_merge_people", { from: from.id, into: into.id }, "The two people are merged.", { personId: into.id });
  },
  host: async (field) => {
    const host = field("host").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!parseHost(host).ok) throw new Error("This is not a site address. Enter only the host, for example acme.bigmachines.com.");
    view = { ...current().view, cell: { target: EVERYONE, host } };
  },
  rule: async (field, { target, host }) => {
    const permissions = Object.fromEntries(PERMISSIONS.filter((permission) => field(permission) !== "").map((permission) => [permission, field(permission) === "yes"])) as Partial<Record<PermissionId, boolean>>;
    return saveRule({ ...targetOfKey(target ?? ""), host: host || null, level: (field("level") || null) as AccessLevel | null, permissions });
  },
  group: async (field, { id }) => change("admin_save_group", { id: id ?? null, name: field("name") }, "The group is saved."),
  limit: async (field, { target }) => {
    const { data } = current().view;
    const count = (name: string): number | null => (field(name) === "" ? null : Number(field(name)));
    const limit: LimitRecord = { ...targetOfKey(target ?? ""), day: count("day"), month: count("month") };
    return isSureFor(limit, peopleWithOtherLimit(data, withLimit(data, limit)), data) ? change("admin_set_limit", limit, "The limit is saved.") : undefined;
  },
  message: async (field) => {
    const { data } = current().view;
    const target = targetOfKey(field("target"));
    const count = audienceOf(data, target).length;
    if (!isSure(`Send “${field("title")}” to ${people(count, data.people.length)}?`)) return;
    return change("admin_send_message", { ...target, kind: field("kind"), title: field("title"), text: field("text"), link: field("link") || null, endsAt: field("endsAt") === "" ? null : new Date(field("endsAt")).toISOString() }, "The message is sent. Open windows show it within a minute.");
  },
  switch: async (field) => {
    const { data } = current().view;
    const range = { fromVersion: field("fromVersion") || null, toVersion: field("toVersion") || null };
    if (range.fromVersion !== null && range.toVersion !== null && isOlder(range.toVersion, range.fromVersion)) throw new Error("The last version must not be older than the first one.");
    const count = peopleWithVersion(data.people, (version) => isInRange(version, range));
    if (!isSure(`Switch this off? ${people(count, data.people.length)} use such a version.`)) return;
    return change("admin_save_switch", { id: null, permission: field("permission"), ...range, reason: field("reason") }, "The feature is switched off.");
  },
  settings: async (field) => {
    const { data } = current().view;
    const minimumVersion = field("minimumVersion") || null;
    if (minimumVersion !== null && !isVersion(minimumVersion)) throw new Error("A version has three numbers, for example 0.1.129.");
    const older = minimumVersion === null ? 0 : peopleWithVersion(data.people, (version) => isOlder(version, minimumVersion));
    const unreviewed = data.people.filter(({ reviewed }) => !reviewed).length;
    if (!isSure(`Save the settings? ${people(older, data.people.length)} use a version below the minimum, and ${people(unreviewed, data.people.length)} are new.`)) return;
    return change("admin_set_settings", { accessForNew: field("accessForNew"), minimumVersion }, "The settings are saved.");
  },
};

root.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLElement>("[data-do]");
  const action = BUTTONS[button?.dataset.do ?? ""];
  if (button !== null && action !== undefined) void run(() => action({ ...button.dataset }));
});

root.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const action = FORMS[form.dataset.form ?? ""];
  // Read now: the page is drawn again before the work ends.
  const values = new FormData(form);
  if (action !== undefined) void run(() => action((name) => String(values.get(name) ?? "").trim(), { ...form.dataset }));
});

/** With a sign-in that is kept on this computer, the pages open at once. */
async function start(): Promise<void> {
  if (site === null) return;
  const kept = new Auth(site, Date.now, browserStore);
  if (!(await kept.resume())) return;
  [auth, api] = [kept, new Api(site, kept)];
  await load();
}

root.innerHTML = html`<p>Loading…</p>`.text;
void run(start);
