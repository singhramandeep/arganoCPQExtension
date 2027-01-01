// The pages of the console. Each function gives HTML for what main.ts knows; nothing here changes anything.

import { PERMISSION_NAMES } from "../../src/shared/access.ts";
import { editorName, eventWords, type ActionTitles } from "../../src/shared/activity-words.ts";
import { addDays, indiaDay, mondayOf } from "../../src/shared/india-time.ts";
import { ACCESS_LEVELS, PERMISSIONS, type AccessLevel } from "../../src/shared/service-contract.ts";
import { compareVersions } from "../../src/shared/versions.ts";
import type { NextStep } from "./auth.ts";
import { number, writtenChart } from "./charts.ts";
import { dashboard, dashboardChart, lineKeys } from "./dashboard.ts";
import { fullSlots, PERIODS, rangeOf, type Slot } from "./figures.ts";
import { html, type Html } from "./html.ts";
import {
  aiShare, audienceOf, gridRow, inboxOf, installationsOf, isMatch, lastSeen, LEVEL_NAMES, limitOf, logText, personName, personTitle, siteOf, sumBy, targetName, targetsOf, timeText,
  type ConsoleData, type Counts, type DayRow, type EventRow, type PersonRecord, type Target,
} from "./model.ts";
import { LEVEL_TEXTS, panelOf, placeOf } from "./panels.ts";
import { button, choices, field, option, row, sortable, table, type Column } from "./parts.ts";
import { PAGES, personLink, targetKey, type Filter, type PageId, type View } from "./view.ts";

const time = (iso: string | null): string => (iso === null ? "" : timeText(iso));
const block = (title: string, body: Html, about = "", more: Html = html``): Html => html`<section class="block"><div class="head"><h2>${title}</h2>${more}</div>${about !== "" && html`<p class="soft">${about}</p>`}${body}</section>`;

// ---- Sign-in

export function signInPage(step: NextStep | null, site: { url: string; publishableKey: string } | null, problem: string, email = ""): Html {
  const warning = problem !== "" && html`<p class="notice error" role="alert">${problem}</p>`;
  if (step !== null) {
    const enrol = step.kind === "enrol" && html`<p>Scan this code with an authenticator app on your phone. Delete older entries for this console in the app first: only the newest code works. You need the app about once a week.</p><img class="qr" alt="QR code for the authenticator app" src="${step.qrImage}"><p>Without a camera, enter this key in the app: <code>${step.secret}</code></p>`;
    return html`<main class="sign-in"><h1>Access console</h1>${warning}${enrol}<form data-form="code">${field("Code of your authenticator app", html`<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required autofocus>`)}<button class="btn main">Continue</button>${button("Cancel", "signOut")}</form></main>`;
  }
  const address = site === null && html`${field("Project URL of the access service", html`<input name="url" type="url" placeholder="https://abcdefgh.supabase.co" required>`)}${field("Publishable key", html`<input name="key" placeholder="sb_publishable_…" required>`)}`;
  return html`<main class="sign-in"><h1>Access console</h1><p class="soft">For super admins of Oracle CPQ BML Workbench.</p>${warning}<form data-form="signIn">${address}${field("Email", html`<input name="email" type="email" autocomplete="username" value="${email}" required>`)}${field("Password", html`<input name="password" type="password" autocomplete="current-password" required>`)}<p class="soft small">You stay signed in on this computer for 7 days. Use Sign out on a computer that others use.</p><button class="btn main">Sign in</button>${site !== null && button("Use another service", "otherService")}</form></main>`;
}

// ---- Inbox

function inbox({ data, now }: View): Html {
  const items = inboxOf(data, now);
  return items.length === 0
    ? html`<p class="soft">Nothing needs your attention.</p>`
    : html`<ul class="items">${items.map(({ title, text, isBad, actions }) => html`<li class="${isBad ? "bad" : ""}"><div><h2>${title}</h2><p class="soft">${text}</p></div><div class="acts">${actions.map(({ label, does, data: values }) => button(label, does, values))}</div></li>`)}</ul>`;
}

// ---- People

const newestVersion = (person: PersonRecord): string => installationsOf(person).map(({ extensionVersion }) => extensionVersion).sort(compareVersions).at(-1) ?? "";
const groupName = ({ state }: ConsoleData, id: string | null): string => state.groups.find((group) => group.id === id)?.name ?? "";

function peopleColumns({ data, days }: View): Column<PersonRecord>[] {
  const active = new Map<string, number>();
  for (const { personId, actions, created, edited, deleted } of days) if (actions + created + edited + deleted > 0) active.set(personId, (active.get(personId) ?? 0) + 1);
  const newest = (person: PersonRecord) => [...person.computers].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))[0];
  return [
    { id: "name", name: "Person", isFixed: true, sort: (one) => personName(one).toLowerCase(), cell: (one) => html`<button type="button" class="text" data-do="openPerson" data-id="${one.id}">${personName(one)}</button>` },
    { id: "computer", name: "Computer", sort: (one) => newest(one)?.machineName ?? "", cell: (one) => one.computers.map(({ machineName }) => machineName).join(", ") },
    { id: "user", name: "Windows user", sort: (one) => newest(one)?.windowsUser ?? "", cell: (one) => newest(one)?.windowsUser ?? "" },
    { id: "email", name: "Email", sort: (one) => newest(one)?.email ?? "", cell: (one) => newest(one)?.email ?? "" },
    { id: "ip", name: "IP address", cell: (one) => [...new Set(installationsOf(one).flatMap(({ ip }) => (ip === null ? [] : [ip])))].join(", ") },
    { id: "group", name: "Group", sort: (one) => groupName(data, one.groupId), cell: (one) => groupName(data, one.groupId) },
    { id: "version", name: "Version", cell: newestVersion },
    { id: "days", name: "Active days of 30", isNumber: true, sort: (one) => active.get(one.id) ?? 0, cell: (one) => active.get(one.id) ?? 0 },
    { id: "last", name: "Last seen", sort: lastSeen, cell: (one) => time(lastSeen(one)) },
    { id: "state", name: "State", sort: ({ reviewed }) => (reviewed ? 1 : 0), cell: ({ reviewed }) => (reviewed ? "Reviewed" : html`<b>New</b>`) },
  ];
}

function people(view: View): Html {
  const person = view.data.people.find(({ id }) => id === view.personId);
  if (person !== undefined) return personPage(view, person);
  const found = view.data.people.filter((one) => isMatch(one, view.search));
  const { menu, table: list } = sortable("people", peopleColumns(view), found, view.tables.people, view.data.people.length === 0 ? "Nobody yet. People appear after they started the extension." : "Nobody matches.", view.openMenu);
  return html`<div class="tools"><input id="find" type="search" placeholder="Name, email, computer or address" value="${view.search}" data-find aria-label="Find a person"><span class="soft small">${number(found.length)} of ${number(view.data.people.length)}</span>${menu}</div>${list}`;
}

/** The days of one person as the columns of a chart. */
function slotsOf(days: readonly DayRow[], isWeekly: boolean): Slot[] {
  const slots = new Map<string, Slot>();
  for (const { day, typedLines, aiLines, largeInsertLines } of days) {
    const start = isWeekly ? mondayOf(day) : day;
    const slot = slots.get(start) ?? { start, people: 1, typed: 0, ai: 0, large: 0, deployed: 0, deployFailed: 0 };
    slots.set(start, { ...slot, typed: slot.typed + typedLines, ai: slot.ai + aiLines, large: slot.large + largeInsertLines });
  }
  return [...slots.values()];
}
const daysOf = (view: View): DayRow[] => view.days.filter(({ personId }) => personId === view.personId);

function personPage(view: View, person: PersonRecord): Html {
  const { data, period } = view;
  const limit = limitOf(data, person.id);
  const used = data.state.used.find(({ personId }) => personId === person.id);
  const days = daysOf(view);
  const sum = sumBy(days, "personId")[0];
  const target: Target = { who: "person", id: person.id };
  const email = person.computers.find((one) => one.email !== "")?.email ?? "No email entered";
  const answers = (id: string): Html => html`${button("Same computer", "answerKey", { id, same: "yes" }, "btn")} ${button("Another computer", "answerKey", { id, same: "no" }, "btn")}`;
  const computers = person.computers.map((computer) => html`<div class="computer"><div class="head"><h3>${computer.machineName}</h3>${person.computers.length > 1 && button("Split off as another person", "split", { id: computer.id, name: computer.machineName }, "text small")}</div>
<p class="soft">${computer.name || "No name entered"}, Windows user ${computer.windowsUser}. First seen ${time(computer.firstSeenAt)}.</p>
${table(["Editor", "Version", "System", "IP address", "Last seen", "Key"], computer.installations.map((one) => row(editorName(one.editor), one.extensionVersion, one.osVersion, one.ip ?? "", time(one.lastSeenAt), one.confirmed ? "Known" : html`<b class="worse">Different key</b><br>${answers(one.id)}`)), "")}
<details><summary>History of names and addresses</summary>${table(["What", "Value", "First seen", "Last seen"], computer.installations.flatMap(({ history }) => history).map((one) => row({ machineName: "Machine name", windowsUser: "Windows user", name: "Name", email: "Email", ip: "IP address" }[one.field], one.value, time(one.firstSeenAt), time(one.lastSeenAt))), "No history.")}</details></div>`);
  const fact = (name: string, value: string): Html => html`<div><dt>${name}</dt><dd>${value}</dd></div>`;
  const places = gridRow(sitesInOrder(data), target);
  return html`<button type="button" class="text" data-do="allPeople">All people</button><div class="who"><div><h2>${personName(person)}</h2><p class="soft">${email}, ${groupName(data, person.groupId) || "no group"}</p></div><div class="acts">${!person.reviewed && button("Mark as reviewed", "review", { id: person.id }, "btn main")}${button("Change access", "accessOf", { id: person.id })}${button("Change group", "panel", { panel: "person", id: person.id })}${button("Change AI limit", "panel", { panel: "limit", target: targetKey(target) })}${data.people.length > 1 && button("Merge", "panel", { panel: "merge", id: person.id })}</div></div>
${!person.reviewed && html`<p class="notice">New: until you review this person, the access for new computers (${LEVEL_NAMES[data.state.settings.accessForNew]}) counts when it is stricter than the rules.</p>`}
${person.maybeKnown.length > 0 && html`<p class="notice">May be the same person as ${person.maybeKnown.map((id, at) => html`${at > 0 && ", "}${personLink(data, id)}`)}. They have the same Windows user or email.</p>`}
<dl class="facts">${fact("Active days", `${new Set(days.filter((one) => one.actions + one.created + one.edited + one.deleted > 0).map(({ day }) => day)).size} of ${period}`)}${fact("Active time", `${number((sum?.activeMinutes ?? 0) / 60)} h`)}${fact("Actions", number(sum?.actions ?? 0))}${fact("Scripts created", number(sum?.created ?? 0))}${fact("AI share", (sum && aiShare(sum)) || "–")}${fact("AI limit today", limit?.day === null || limit?.day === undefined ? `${used?.day ?? 0}, no limit` : `${used?.day ?? 0} of ${limit.day}`)}${fact("AI limit this month", limit?.month === null || limit?.month === undefined ? `${used?.month ?? 0}, no limit` : `${used?.month ?? 0} of ${limit.month}`)}</dl>
<section class="pair"><div><div class="head"><h2>Lines each ${period === 90 ? "week" : "day"}</h2>${lineKeys}</div><div data-chart="mine"></div><p class="note">Lines and minutes are estimates.</p></div><div><h2>Access</h2><table><tbody>${places.map((one) => html`<tr><td title="${one.host ?? ""}">${placeOf(data, one.host).split(",")[0] ?? ""}</td><td class="${one.level === "noAccess" ? "worse" : ""}">${LEVEL_NAMES[one.level]}${one.denied.length > 0 && html`<br><span class="soft small">${one.denied.length} ${one.denied.length === 1 ? "feature" : "features"} off</span>`}</td><td class="soft small">${one.decided}</td></tr>`)}</tbody></table></div></section>
<section class="block"><div class="head"><h2>Last activity</h2>${button("All activity", "activityOf", { id: person.id }, "text small")}</div>${recent(view.events.slice(0, 12), view.titles)}</section><section><h2>${person.computers.length === 1 ? "Computer" : `${person.computers.length} computers`}</h2>${computers}</section>`;
}

function recent(events: readonly EventRow[], titles: ActionTitles): Html {
  const items = events.flatMap(({ event }) => {
    const words = eventWords(event, titles);
    const isBad = event.type === "action" && (event.result === "failed" || event.result === "refused");
    return words === null ? [] : [html`<li><span class="soft small">${time(event.at).replace(" IST", "")}</span><div><b>${words.what}</b><br><span class="${isBad ? "worse" : "soft"}">${[words.result, words.script, words.where].filter((part) => part !== "").join(". ")}</span></div></li>`];
  });
  return items.length === 0 ? html`<p class="soft">Nothing in the last 30 days.</p>` : html`<ul class="log">${items}</ul>`;
}

// ---- Environments

const ICONS: Readonly<Record<AccessLevel, string>> = {
  noAccess: "M4 4l8 8M12 4l-8 8", readOnly: "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6.2a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6", readWrite: "M3 13l.7-3L11 2.7l2.3 2.3L6 12.3z",
};
/** The sites of one customer side by side, DEV before TEST before PROD. */
function sitesInOrder(data: ConsoleData): ConsoleData {
  const order = ["DEV", "TEST", "PROD", "other", null];
  const key = (host: string): string => { const site = siteOf(data, host); return `${site.customer.toLowerCase()} ${order.indexOf(site.type)} ${host}`; };
  return { ...data, state: { ...data.state, hosts: [...data.state.hosts].sort((a, b) => key(a.host).localeCompare(key(b.host))) } };
}

function environments({ data: all, panel, search }: View): Html {
  const data = sitesInOrder(all);
  const { hosts } = data.state;
  const line = (target: Target): Html => html`<tr><th scope="row">${target.who === "person" ? personLink(data, target.id ?? "") : html`<b>${targetName(data, target).replace(/^Group /, "")}</b>`}</th>${gridRow(data, target).map((one) => {
    const isOpen = panel?.kind === "rule" && targetKey(panel.target) === targetKey(target) && panel.host === one.host;
    return html`<td><button type="button" class="cell${one.isOwn && " own"}${one.level === "noAccess" && " none"}" data-do="panel" data-panel="rule" data-target="${targetKey(target)}" data-host="${one.host ?? ""}" aria-expanded="${isOpen ? "true" : "false"}" title="${one.decided}: ${LEVEL_TEXTS[one.level]}${one.denied.length > 0 && `. Off: ${one.denied.join(", ")}`}"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[one.level]}"/></svg>${LEVEL_NAMES[one.level]}${one.denied.length > 0 && `, ${one.denied.length} off`}</button></td>`;
  })}</tr>`;
  const targets = targetsOf(data);
  const found = targets.filter(({ who, id }) => who === "person" && data.people.some((person) => person.id === id && isMatch(person, search)));
  const part = (title: string): Html => html`<tr class="split"><td colspan="${hosts.length + 2}">${title}</td></tr>`;
  const groups = targets.filter(({ who }) => who === "group");
  return html`<div class="tools"><input id="find" type="search" placeholder="Find a person" value="${search}" data-find aria-label="Find a person">${button("Add a site", "panel", { panel: "site" })}<span class="soft small">Shaded: set here. Grey: comes from another rule. Select a cell to change it, or a site to name it.</span></div>
<div class="board"><table><thead><tr><th scope="col">Who</th><th scope="col"><span class="site"><b>All environments</b><span class="type">Where nothing else is set</span></span></th>${hosts.map(({ host }) => {
    const site = siteOf(data, host);
    return html`<th scope="col"><button type="button" class="site" data-do="panel" data-panel="site" data-host="${host}" title="${host}"><b>${site.customer}</b><span class="type${site.type === "PROD" && " prod"}">${site.type === null ? "Type not set" : site.type === "other" ? "Other" : site.type}</span></button></th>`;
  })}</tr></thead><tbody>${line({ who: "everyone", id: null })}${groups.length > 0 && html`${part("Groups")}${groups.map(line)}`}${part(`People (${found.length})`)}${found.map(line)}</tbody></table></div>`;
}

// ---- Activity

const COUNT_COLUMNS: readonly (readonly [id: keyof Counts, name: string])[] = [
  ["activeMinutes", "Active minutes"], ["actions", "Actions"], ["failed", "Failed"], ["refused", "Refused"], ["typedLines", "Typed"], ["aiLines", "AI"], ["largeInsertLines", "Large inserts"],
  ["deletedLines", "Deleted lines"], ["created", "Created"], ["edited", "Edited"], ["deleted", "Deleted"], ["generations", "Generations"],
];
const TYPES = [["", "All kinds"], ["action", "Actions"], ["lines", "Changes in scripts"], ["ai", "AI answers"]] as const;
const RESULTS = [["", "All results"], ["done", "Done"], ["failed", "Failed"], ["cancelled", "Cancelled"], ["refused", "Refused"]] as const;

function eventTable(data: ConsoleData, events: readonly EventRow[], titles: ActionTitles): Html {
  const rows = events.flatMap(({ personId, machineName, confirmed, event }) => {
    const words = eventWords(event, titles);
    return words === null ? [] : [row(time(event.at), personLink(data, personId), confirmed ? machineName : `${machineName} (Different key)`, words.what, words.result, words.script, words.where)];
  });
  return table(["Time", "Person", "Computer", "What", "Result", "Script", "Environment"], rows, "No entry fits. Details are kept for 90 days.");
}

function activity(view: View): Html {
  const { data, days, events, filter, hasMore, titles } = view;
  type Sum = Counts & { key: string };
  const sums = sumBy(days.filter(({ personId }) => filter.personId === "" || personId === filter.personId), "personId");
  const nameOf = (id: string): string => personTitle(data.people.find((one) => one.id === id));
  const columns: Column<Sum>[] = [
    { id: "person", name: "Person", isFixed: true, sort: ({ key }) => nameOf(key).toLowerCase(), cell: ({ key }) => personLink(data, key) },
    ...COUNT_COLUMNS.map(([id, name]): Column<Sum> => ({ id, name, isNumber: true, sort: (one) => one[id], cell: (one) => number(one[id]) })),
    { id: "share", name: "AI share", isNumber: true, cell: aiShare },
  ];
  const { menu, table: totals } = sortable("totals", columns, sums, view.tables.totals, "Nothing was recorded in these days.", view.openMenu);
  const select = (name: keyof Filter, label: string, options: readonly Html[]): Html => html`<label>${label}<select id="filter-${name}" name="${name}">${options}</select></label>`;
  const chip = (name: keyof Filter, text: string | undefined): Html | false => filter[name] !== "" && text !== undefined && html`<span class="chip">${text}<button type="button" data-do="clearFilter" data-name="${name}" aria-label="Remove the filter ${text}">×</button></span>`;
  const chips = [chip("personId", nameOf(filter.personId)), chip("host", placeOf(data, filter.host || null)), chip("type", TYPES.find(([id]) => id === filter.type)?.[1]), chip("result", RESULTS.find(([id]) => id === filter.result)?.[1])].filter((one) => one !== false);
  const today = indiaDay(view.now);
  const quick = [["Today", 0], ["7 days", 6], ["30 days", 29], ["90 days", 89]] as const;
  return html`<form data-form="filter" data-auto class="filters"><div class="seg" role="group" aria-label="Days">${quick.map(([label, back]) => html`<button type="button" data-do="lastDays" data-back="${back}" aria-pressed="${filter.to === today && filter.from === addDays(today, -back) ? "true" : "false"}">${label}</button>`)}</div><label>From<input id="filter-from" name="from" type="date" value="${filter.from}" required></label><label>To<input id="filter-to" name="to" type="date" value="${filter.to}" required></label>
${select("personId", "Person", [option("", "Everyone", filter.personId), ...targetsOf(data).filter(({ who }) => who === "person").map((target) => option(target.id ?? "", targetName(data, target), filter.personId))])}${select("host", "Environment", [option("", "All", filter.host), ...sitesInOrder(data).state.hosts.map(({ host }) => option(host, placeOf(data, host), filter.host))])}${select("type", "Kind", TYPES.map(([id, label]) => option(id, label, filter.type)))}${select("result", "Result", RESULTS.map(([id, label]) => option(id, label, filter.result)))}</form>
${chips.length > 0 && html`<div class="chips">${chips}</div>`}
${block("Totals", totals, "Days in India time, for all environments and kinds. Lines and minutes are estimates.", html`<div class="acts">${sums.length > 0 && button("Save days as CSV", "csvDays")}${menu}</div>`)}
${block("Entries", html`${eventTable(data, events, titles)}${hasMore && html`<p>${button("Show older entries", "moreEvents")}</p>`}`, "", events.length > 0 ? button("Save all entries as CSV", "csvEvents") : html``)}`;
}

// ---- Groups and limits

function groups({ data, search }: View): Html {
  const { state } = data;
  const limits = targetsOf(data).filter(({ who, id }) => who !== "person" || (search === "" ? state.limits.some((one) => one.id === id) || state.used.some((one) => one.personId === id) : data.people.some((person) => person.id === id && isMatch(person, search))));
  const limitRow = (target: Target): Html => {
    const limit = state.limits.find(({ who, id }) => who === target.who && id === target.id);
    const ids = new Set(audienceOf(data, target).map(({ id }) => id));
    const used = state.used.filter(({ personId }) => ids.has(personId));
    const sum = (span: "day" | "month"): string => number(used.reduce((total, one) => total + one[span], 0));
    return html`<tr><td>${target.who === "person" ? personLink(data, target.id ?? "") : html`<b>${targetName(data, target)}</b>`}</td><td class="n">${limit?.day ?? "–"}</td><td class="n">${limit?.month ?? "–"}</td><td class="n">${sum("day")}</td><td class="n">${sum("month")}</td><td>${button(limit === undefined ? "Set limit" : "Change limit", "panel", { panel: "limit", target: targetKey(target) }, "text")}</td></tr>`;
  };
  const head = ["Who", "Limit a day", "Limit a month", "Used today", "Used this month", ""];
  return html`${block("Groups", table(["Group", "People", ""], state.groups.map(({ id, name }) => row(html`<b>${name}</b>`, audienceOf(data, { who: "group", id }).map(personTitle).join(", ") || "Nobody", button("Edit", "panel", { panel: "group", id }, "text"))), "There are no groups yet. A group shares rules, limits and messages."), "", button("New group", "panel", { panel: "group" }, "btn main"))}
${block("AI limits", html`<div class="tools"><input id="find" type="search" placeholder="Find a person" value="${search}" data-find aria-label="Find a person"><span class="soft small">Without a search: people who used AI this month or have a limit of their own</span></div><div class="scroll"><table><thead><tr>${head.map((name, at) => html`<th scope="col" class="${at > 0 && at < 5 && "n"}">${name}</th>`)}</tr></thead><tbody>${limits.map(limitRow)}</tbody></table></div>`, "For each person. Days and months start at midnight IST.")}`;
}

// ---- Messages

function messages({ data, now }: View): Html {
  return html`${block("Sent messages", table(["Sent", "To", "Kind", "Message", "Ends", "Seen by", ""], data.state.messages.map((one) => {
    const target: Target = { who: one.who, id: one.targetId };
    const audience = audienceOf(data, target);
    const seen = audience.filter(({ id }) => one.seenBy.includes(id));
    const isOver = one.endsAt !== null && Date.parse(one.endsAt) <= now;
    return row(time(one.createdAt), targetName(data, target), one.kind === "important" ? "Important" : "Info", html`<b>${one.title}</b><br>${one.text}${one.link !== null && html`<br><span class="soft">${one.link}</span>`}`, one.endsAt === null ? "Never" : `${time(one.endsAt)}${isOver ? " (ended)" : ""}`, html`${number(seen.length)} of ${number(audience.length)}${seen.length > 0 && html`<details><summary>Who</summary>${seen.map(personTitle).join(", ")}</details>`}`, button("Delete", "deleteMessage", { id: one.id, name: one.title }, "text danger"));
  }), "No message was sent yet."), "", button("New message", "panel", { panel: "message" }, "btn main"))}`;
}

// ---- Switches and versions

function switches({ data }: View): Html {
  const { settings, switches: off } = data.state;
  const range = (from: string | null, to: string | null): string => (from === null && to === null ? "all versions" : from === null ? `versions up to ${to}` : to === null ? `versions from ${from}` : `versions ${from} to ${to}`);
  const items = PERMISSIONS.map((permission) => {
    const own = off.filter((one) => one.permission === permission);
    return html`<li><div><b>${PERMISSION_NAMES[permission]}</b>${own.map((one) => html`<p class="soft">Off in ${range(one.fromVersion, one.toVersion)}: ${one.reason}</p>`)}</div><button type="button" class="switch" role="switch" aria-checked="${own.length === 0 ? "true" : "false"}" aria-label="${PERMISSION_NAMES[permission]}" data-do="toggle" data-permission="${permission}"></button></li>`;
  });
  return html`${block("Features", html`<ul class="switches">${items}</ul>`, "A feature that is off here is off for everyone, also for people who are allowed to use it.")}
${block("Versions and new computers", html`<form data-form="settings"><div class="two">${field("Minimum version", html`<input name="minimumVersion" pattern="[0-9]+\\.[0-9]+\\.[0-9]+" placeholder="None" value="${settings.minimumVersion ?? ""}">`, "Below it every call to CPQ and every AI button is refused with “Please update”. Versions up to 0.1.128 do not ask the access service, so nothing here stops them.")}<div>${choices("accessForNew", "Access for new computers", ACCESS_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level], text: LEVEL_TEXTS[level] })), settings.accessForNew)}</div></div><button class="btn main">Save settings</button></form>`)}`;
}

// ---- Change log

const changeLog = ({ data, log, hasMore }: View): Html =>
  html`<p class="soft">Every change that a super admin made. Nobody can change this list.</p>${table(["Time", "Super admin", "Change", ""], log.map((one) => row(time(one.at), one.email, logText(data, one), html`<details><summary>Details</summary><pre>${JSON.stringify(one.details, null, 2)}</pre></details>`)), "Nothing was changed yet.")}${hasMore && html`<p>${button("Show older changes", "moreLog")}</p>`}`;

// ---- The page

const BODIES: Readonly<Record<PageId, (view: View) => Html>> = { dashboard, inbox, people, environments, activity, groups, messages, switches, log: changeLog };

export function chartOf(view: View, kind: string, width: number): Html {
  if (kind !== "mine") return dashboardChart(view, kind, width);
  const range = rangeOf(view.period, view.now);
  return writtenChart(fullSlots(slotsOf(daysOf(view), range.step === "week"), range), range.step === "week", width);
}

export function consolePage(view: View, problem: string): Html {
  const { page, customer, data } = view;
  const waiting = inboxOf(data, view.now).length;
  const nav = (Object.keys(PAGES) as PageId[]).map((one) => html`<button type="button" data-do="page" data-page="${one}"${one === page && html` aria-current="page"`}>${PAGES[one]}${one === "inbox" && waiting > 0 && html`<span class="count">${waiting}</span>`}</button>`);
  const isDashboard = page === "dashboard";
  const names = [...new Set([...data.state.sites.filter((site) => site.customer !== site.host).map((site) => site.customer), ...(customer === "" ? [] : [customer])])].sort((a, b) => a.localeCompare(b));
  const periods = (isDashboard || (page === "people" && view.personId !== null)) && html`<div class="seg" role="group" aria-label="Period">${PERIODS.map((days) => html`<button type="button" data-do="period" data-days="${days}" aria-pressed="${view.period === days ? "true" : "false"}">${days} days</button>`)}</div>`;
  const tools = isDashboard && html`${customer !== "" && html`<span class="chip">${customer}<button type="button" data-do="customer" data-customer="" aria-label="Show all customers">×</button></span>`}<select id="customer" data-customer aria-label="Customer">${option("", "All customers", customer)}${names.map((name) => option(name, name, customer))}</select>`;
  return html`<div class="shell"><nav class="rail" aria-label="Pages"><div class="brand">Access console</div>${nav}<button type="button" class="push" data-do="theme">${view.isDark ? "Light mode" : "Dark mode"}</button><button type="button" data-do="signOut">Sign out</button><span class="loaded">Loaded ${time(new Date(view.now).toISOString())}</span></nav>
<div class="work"><div class="top"><h1 tabindex="-1">${PAGES[page]}</h1>${tools}${periods}${button("Refresh", "reload")}${isDashboard && button("Save as PDF", "pdf", {}, "btn main")}</div><main>${problem !== "" && html`<p class="notice error" role="alert">${problem}</p>`}${BODIES[page](view)}</main></div>${view.panel !== null && panelOf(data, view.panel)}</div>`;
}

