// The console in the browser: keeps the state, calls the service and draws the page again after each step. It runs on the
// computer of the super admin and holds no secret; the database checks every call.

import { PERMISSION_NAMES } from "../../src/shared/access.ts";
import { addDays, indiaDay, indiaDayStart } from "../../src/shared/india-time.ts";
import { SERVICE_ADDRESS } from "../../src/shared/service-address.ts";
import { parseHost, PERMISSIONS, type AccessLevel, type PermissionId } from "../../src/shared/service-contract.ts";
import { Api } from "./api.ts";
import { Auth, SignInError, type NextStep, type ServiceSite } from "./auth.ts";
import { assumptionsOf, hoursCell, rangeText, report } from "./dashboard.ts";
import { estimateOf, PERIODS, rangeOf, type Dashboard } from "./figures.ts";
import { html } from "./html.ts";
import { browserStore } from "./session-store.ts";
import {
  audienceOf, daysCsv, eventsCsv, isInRange, isOlder, isVersion, peopleWithOtherAccess, peopleWithOtherLimit, peopleWithVersion, personTitle, targetName, withLimit, withRule,
  type ConsoleData, type EventRow, type LimitRecord, type RuleRecord, type Target,
} from "./model.ts";
import { chartOf, consolePage, signInPage } from "./pages.ts";
import { PAGES, targetOfKey, type Filter, type PageId, type Panel, type TableId, type View } from "./view.ts";

/** Put in by scripts/console.mjs, from package.json. */
declare const ACTION_TITLES: Record<string, string>;

const EVENTS_IN_ONE_CALL = 500;
const CHANGES_IN_ONE_CALL = 100;
const MAX_CSV_CALLS = 100;
const SITE = "access-console-site";
const EMAIL = "access-console-email";
const THEME = "access-console-theme";
const TABLES = "access-console-tables";
const ERROR_MS = 12_000;
const DONE_MS = 4_000;

const root = document.querySelector("#app") as HTMLElement;
const tipBox = document.querySelector("#tip") as HTMLElement;
const toastBox = document.querySelector("#toast") as HTMLElement;
const paper = document.querySelector("#print") as HTMLElement;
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

/** The columns that the person hid, on this computer. */
function savedTables(): View["tables"] {
  const tables: View["tables"] = { people: { sort: "last", isUp: false, hidden: ["user", "email", "ip"] }, totals: { sort: "person", isUp: true, hidden: ["deletedLines", "created", "deleted"] } };
  try {
    const raw = JSON.parse(localStorage.getItem(TABLES) ?? "{}") as Record<string, unknown>;
    const hidden = (id: TableId): readonly string[] => { const list = raw[id]; return Array.isArray(list) ? list.filter((one) => typeof one === "string") : tables[id].hidden; };
    return { people: { ...tables.people, hidden: hidden("people") }, totals: { ...tables.totals, hidden: hidden("totals") } };
  } catch {
    return tables;
  }
}

function setTheme(isDark: boolean): void {
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, isError = false): void {
  toastBox.textContent = text;
  toastBox.className = isError ? "on bad" : "on";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove("on"), isError ? ERROR_MS : DONE_MS);
}

function drawCharts(): void {
  for (const box of document.querySelectorAll<HTMLElement>("[data-chart]")) if (view !== undefined) box.innerHTML = chartOf(view, box.dataset.chart ?? "", Math.floor(box.clientWidth)).text;
}

function draw(problem = ""): void {
  const active = document.activeElement;
  const [focused, caret] = [active?.id ?? "", active instanceof HTMLInputElement && active.type === "search" ? active.selectionStart : null];
  const scrolled = document.querySelector(".board")?.scrollLeft ?? 0;
  root.innerHTML = (view === undefined ? signInPage(step, site, problem, localStorage.getItem(EMAIL) ?? "") : consolePage(view, problem)).text;
  tipBox.hidden = true;
  drawCharts();
  document.querySelector(".board")?.scrollTo({ left: scrolled });
  const box = focused === "" ? null : document.getElementById(focused);
  box?.focus();
  if (box instanceof HTMLInputElement && caret !== null) box.setSelectionRange(caret, caret);
}

/** The button that opened the panel gets the focus back. The page is drawn again in between, so it is found by its data. */
let opener: string | null = null;
/** What gets the focus after the page is drawn. */
let focusNext: string | null = null;
const keyOf = (element: HTMLElement): string => JSON.stringify(element.dataset);
function focusOpener(): void {
  const wanted = opener;
  opener = null;
  if (wanted !== null) [...document.querySelectorAll<HTMLElement>("main [data-do]")].find((one) => keyOf(one) === wanted)?.focus();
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

const startFilter = (): Filter => ({ from: addDays(indiaDay(Date.now()), -6), to: indiaDay(Date.now()), personId: "", host: "", result: "", type: "" });
const queryOf = ({ from, to, personId, host, result, type }: Filter): object => ({
  from: new Date(indiaDayStart(from)).toISOString(), to: new Date(indiaDayStart(addDays(to, 1)) - 1).toISOString(), personId: personId || null, host: host || null, result: result || null, type: type || null,
});

/** Reads what the page shows. */
async function load(change: Partial<View> = {}): Promise<void> {
  if (api === undefined) return;
  const calls = api;
  const now = Date.now();
  const empty = { figures: null, days: [], events: [], log: [], hasMore: false };
  const before: Omit<View, "data"> = view ?? { page: "dashboard", titles: ACTION_TITLES, now, period: 30, customer: "", filter: startFilter(), search: "", personId: null, panel: null, tables: savedTables(), openMenu: null, isDark: document.documentElement.dataset.theme === "dark", ...empty };
  const next = { ...before, ...change, now, ...empty };
  const { page, filter, personId, period, customer } = next;
  const figuresOf = (back: number): Promise<Dashboard> => calls.dashboard({ ...rangeOf(period, now, back), customer: customer || null });
  const today = indiaDay(now);
  const isPerson = page === "people" && personId !== null;
  const [data, figures, days, events, log] = await Promise.all([
    calls.data(),
    page === "dashboard" ? Promise.all([figuresOf(0), figuresOf(1)]).then(([chosen, earlier]) => ({ now: chosen, before: earlier })) : null,
    page === "activity" ? calls.days(filter.from, filter.to) : page === "people" ? calls.days(addDays(today, 1 - (isPerson ? period : 30)), today) : [],
    page === "activity" ? calls.events(queryOf(filter)) : isPerson ? calls.events(queryOf({ ...startFilter(), from: addDays(today, -29), personId })) : [],
    page === "log" ? calls.log(null) : [],
  ]);
  view = { ...next, data, figures, days, events, log, hasMore: page === "activity" ? events.length === EVENTS_IN_ONE_CALL : log.length === CHANGES_IN_ONE_CALL };
}

/** One step at a time; a second click while one runs does nothing. */
async function run(work: () => Promise<string | void>): Promise<void> {
  if (isBusy) return;
  isBusy = true;
  root.setAttribute("aria-busy", "true");
  try {
    const text = await work();
    draw();
    if (focusNext !== null) document.querySelector<HTMLElement>(focusNext)?.focus();
    focusNext = null;
    if (typeof text === "string") toast(text);
    if (view?.panel === null) focusOpener();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const problem = document.querySelector("#panel .problem");
    if (error instanceof SignInError && view !== undefined) await signOut(text);
    // What was entered in the panel stays.
    else if (problem !== null) problem.textContent = text;
    else if (view === undefined) draw(text);
    else {
      draw();
      toast(text, true);
    }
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
  await load({ panel: null, ...next });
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

/** The panel that a button asks for with its data. */
function panelFor({ panel, id, target, host, permission }: Data): Panel {
  switch (panel) {
    case "rule": return { kind: "rule", target: targetOfKey(target ?? ""), host: host || null };
    case "site": return { kind: "site", host: host || null };
    case "group": return { kind: "group", id: id ?? null };
    case "limit": return { kind: "limit", target: targetOfKey(target ?? "") };
    case "person": case "merge": return { kind: panel, id: id ?? "" };
    case "switch": return { kind: "switch", permission: PERMISSIONS.find((one) => one === permission) ?? "save" };
    default: return { kind: "message" };
  }
}

const BUTTONS: Readonly<Record<string, (data: Data) => Promise<string | void>>> = {
  signOut: () => signOut(),
  otherService: async () => {
    localStorage.removeItem(SITE);
    browserStore.write(null);
    site = SERVICE_ADDRESS;
  },
  reload: () => load(),
  page: async ({ page }) => {
    if (page !== undefined && page in PAGES) await load({ page: page as PageId, personId: null, panel: null, search: "", openMenu: null });
    window.scrollTo(0, 0);
    focusNext = "h1";
  },
  period: ({ days }) => load({ period: PERIODS.find((one) => String(one) === days) ?? 30 }),
  customer: ({ customer }) => load({ customer: customer ?? "" }),
  theme: async () => {
    const isDark = !current().view.isDark;
    setTheme(isDark);
    localStorage.setItem(THEME, isDark ? "dark" : "light");
    view = { ...current().view, isDark };
  },
  pdf: async () => {
    // Paper is white, also when the screen is dark.
    setTheme(false);
    paper.innerHTML = report(current().view).text;
    window.print();
    setTheme(current().view.isDark);
  },
  openPerson: async ({ id }) => {
    await load({ page: "people", personId: id ?? null, panel: null, search: "" });
    window.scrollTo(0, 0);
  },
  allPeople: () => load({ personId: null }),
  activityOf: ({ id, host, result }) => load({ page: "activity", panel: null, filter: { ...startFilter(), personId: id ?? "", host: host ?? "", result: result ?? "" } }),
  accessOf: async ({ id }) => {
    const person = current().view.data.people.find((one) => one.id === id);
    await load({ page: "environments", search: person?.computers[0]?.machineName ?? "", panel: null });
  },
  panel: async (data) => {
    const panel = panelFor(data);
    view = { ...current().view, panel, openMenu: null };
    focusNext = "#panel .x";
  },
  closePanel: async () => {
    view = { ...current().view, panel: null };
  },
  sort: async ({ table, column }) => {
    const { view: now } = current();
    if (table !== "people" && table !== "totals") return;
    const state = now.tables[table];
    view = { ...now, tables: { ...now.tables, [table]: { ...state, sort: column ?? state.sort, isUp: state.sort === column ? !state.isUp : column === "name" || column === "person" } } };
  },
  clearFilter: ({ name }) => load({ filter: { ...current().view.filter, ...(name === undefined ? {} : { [name]: "" }) } }),
  lastDays: ({ back }) => load({ filter: { ...current().view.filter, from: addDays(indiaDay(Date.now()), -Number(back)), to: indiaDay(Date.now()) } }),
  toggle: async ({ permission }) => {
    const { view: now } = current();
    const wanted = PERMISSIONS.find((one) => one === permission);
    if (wanted === undefined) return;
    const off = now.data.state.switches.filter((one) => one.permission === wanted);
    if (off.length === 0) return BUTTONS.panel?.({ panel: "switch", permission: wanted });
    if (!isSure(`Switch on again: ${PERMISSION_NAMES[wanted]}?`)) return;
    for (const { id } of off.slice(1)) await current().api.change("admin_delete", { what: "switch", id });
    return change("admin_delete", { what: "switch", id: off[0]?.id }, "The feature is on again.");
  },
  reviewAll: async () => {
    const fresh = current().view.data.people.filter(({ reviewed }) => !reviewed);
    const names = fresh.map(personTitle).join(", ");
    if (fresh.length === 0 || !isSure(`Mark ${fresh.length} people as reviewed? ${names}`)) return;
    for (const { id, groupId } of fresh.slice(1)) await current().api.change("admin_set_person", { id, groupId, reviewed: true });
    return change("admin_set_person", { id: fresh[0]?.id, groupId: fresh[0]?.groupId ?? null, reviewed: true }, `${fresh.length} people are marked as reviewed.`);
  },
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
  site: async (field, { host }) => {
    const wanted = host || field("host").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!parseHost(wanted).ok) throw new Error("This is not a site address. Enter only the host, for example acme.bigmachines.com.");
    return change("admin_save_site", { host: wanted, customer: field("customer") || null, type: field("type") || null }, "The site is saved.");
  },
  assumptions: async (field) => change("admin_set_assumptions", assumptionsOf(field), "The numbers are saved. The PDF uses them too."),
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
    return change("admin_send_message", { ...target, kind: field("kind"), title: field("title"), text: field("text"), link: field("link") || null, endsAt: field("endsAt") === "" ? null : new Date(`${field("endsAt")}+05:30`).toISOString() }, "The message is sent. Open windows show it within a minute.");
  },
  switch: async (field, { permission }) => {
    const { data } = current().view;
    const range = { fromVersion: field("fromVersion") || null, toVersion: field("toVersion") || null };
    if (range.fromVersion !== null && range.toVersion !== null && isOlder(range.toVersion, range.fromVersion)) throw new Error("The last version must not be older than the first one.");
    const count = peopleWithVersion(data.people, (version) => isInRange(version, range));
    if (!isSure(`Switch this off? ${people(count, data.people.length)} use such a version.`)) return;
    return change("admin_save_switch", { id: null, permission, ...range, reason: field("reason") }, "The feature is switched off.");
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
  if (button === null || action === undefined) return;
  if (button.dataset.do === "panel" || button.dataset.do === "toggle") opener = keyOf(button);
  void run(() => action({ ...button.dataset }));
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && view !== undefined && view.panel !== null) void run(async () => BUTTONS.closePanel?.({}));
});

/** The estimate follows the numbers while they are typed; they count for everyone only after Save. */
function showEstimate(form: HTMLFormElement): void {
  if (view === undefined || view.figures === null) return;
  const values = new FormData(form);
  const estimate = estimateOf(view.figures.now, assumptionsOf((name) => String(values.get(name) ?? "").trim()));
  const write = (selector: string, text: string): void => { const box = document.querySelector(selector); if (box !== null) box.textContent = text; };
  write("[data-range]", rangeText(estimate));
  for (const { key, hours } of estimate.rows) write(`[data-hours="${key}"]`, hoursCell(hours));
  write('[data-hours="ai"]', hoursCell(estimate.aiHours));
}

root.addEventListener("input", (event) => {
  const input = event.target as HTMLInputElement;
  if (input.matches("[data-find]") && view !== undefined && !isBusy) {
    view = { ...view, search: input.value };
    draw();
  }
  if (input.form?.dataset.form === "assumptions") showEstimate(input.form);
});

root.addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const { table, column } = input.dataset;
  if (input.matches("select[data-customer]")) void run(() => load({ customer: input.value }));
  // A date that is half typed is not a filter yet.
  if (input.form?.dataset.auto !== undefined && input.form.checkValidity()) input.form.requestSubmit();
  if (view !== undefined && column !== undefined && (table === "people" || table === "totals")) {
    const state = view.tables[table];
    const hidden = input.checked ? state.hidden.filter((one) => one !== column) : [...state.hidden, column];
    view = { ...view, openMenu: table, tables: { ...view.tables, [table]: { ...state, hidden } } };
    localStorage.setItem(TABLES, JSON.stringify({ people: view.tables.people.hidden, totals: view.tables.totals.hidden }));
    draw();
  }
});

root.addEventListener("pointermove", (event) => {
  const mark = (event.target as Element).closest<HTMLElement | SVGElement>("[data-tip]");
  tipBox.hidden = mark === null;
  if (mark === null) return;
  const { title, lines } = JSON.parse(mark.dataset.tip ?? "{}") as { title: string; lines: [string, string | number][] };
  tipBox.innerHTML = html`<b>${title}</b>${lines.map(([name, value]) => html`<div><span>${name}</span><b>${value}</b></div>`)}`.text;
  tipBox.style.left = `${Math.min(event.clientX + 14, window.innerWidth - tipBox.offsetWidth - 10)}px`;
  tipBox.style.top = `${Math.max(8, event.clientY - tipBox.offsetHeight - 12)}px`;
});
root.addEventListener("pointerleave", () => { tipBox.hidden = true; });

let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawCharts, 80);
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

setTheme(localStorage.getItem(THEME) === "dark");
root.innerHTML = html`<main><p class="soft">Loading…</p></main>`.text;
void run(start);
