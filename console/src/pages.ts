// The pages of the console. Each function gives HTML for what main.ts knows; nothing here changes anything.

import { PERMISSION_NAMES } from "../../src/shared/access.ts";
import { editorName, eventWords, type ActionTitles } from "../../src/shared/activity-words.ts";
import { ACCESS_LEVELS, PERMISSIONS, type AccessLevel } from "../../src/shared/service-contract.ts";
import type { NextStep } from "./auth.ts";
import { html, type Html } from "./html.ts";
import {
  activeSince, aiShare, audienceOf, EVERYONE, gridRow, installationsOf, isMatch, lastSeen, LEVEL_NAMES, limitOf, logText, personName, personTitle, ruleOf, sumBy, targetName, targetsOf, warningsOf,
  type ConsoleData, type Counts, type DayRow, type EventRow, type LogRow, type PersonRecord, type Target, type Warning,
} from "./model.ts";

export const PAGES = { overview: "Overview", people: "People", activity: "Activity", environments: "Environments", groups: "Groups and limits", messages: "Messages and switches", log: "Change log" } as const;
export type PageId = keyof typeof PAGES;

export interface Filter {
  from: string;
  to: string;
  personId: string;
  host: string;
  result: string;
  type: string;
}

export interface View {
  page: PageId;
  data: ConsoleData;
  titles: ActionTitles;
  now: number;
  days: readonly DayRow[];
  /** Refused and failed actions on the Overview, or the entries of the filter on Activity. */
  events: readonly EventRow[];
  hasMore: boolean;
  filter: Filter;
  search: string;
  personId: string | null;
  /** The cell of the grid that is open. */
  cell: { target: Target; host: string | null } | null;
  log: readonly LogRow[];
}

const number = (count: number): string => count.toLocaleString("en-US");
const time = (iso: string | null): string => (iso === null ? "" : new Date(iso).toLocaleString());
const counted = (count: number, one: string, many = `${one}s`): string => `${number(count)} ${count === 1 ? one : many}`;
const option = (value: string, label: string, chosen: string): Html => html`<option value="${value}"${value === chosen && html` selected`}>${label}</option>`;
const table = (columns: readonly string[], rows: readonly Html[], empty: string): Html =>
  rows.length === 0 ? html`<p class="soft">${empty}</p>` : html`<div class="scroll"><table><thead><tr>${columns.map((column) => html`<th scope="col">${column}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
const row = (...cells: (string | number | Html)[]): Html => html`<tr>${cells.map((one) => html`<td>${one}</td>`)}</tr>`;
const section = (title: string, body: Html, about = ""): Html => html`<section><h2>${title}</h2>${about !== "" && html`<p class="soft">${about}</p>`}${body}</section>`;
const personLink = (data: ConsoleData, id: string): Html => {
  const person = data.people.find((one) => one.id === id);
  return person === undefined ? html`${personName(person)}` : html`<button type="button" class="link" data-do="openPerson" data-id="${id}">${personTitle(person)}</button>`;
};
/** A choice of targets; the value is "who:id". */
const targetOptions = (data: ConsoleData, chosen: string): Html[] => targetsOf(data).map((target) => option(targetKey(target), targetName(data, target), chosen));
export const targetKey = ({ who, id }: Target): string => `${who}:${id ?? ""}`;
export function targetOfKey(key: string): Target {
  const [who, id] = key.split(":");
  return who === "person" || who === "group" ? { who, id: id ?? null } : EVERYONE;
}

// ---- Sign-in

export function signInPage(step: NextStep | null, site: { url: string; publishableKey: string } | null, problem: string, email = ""): Html {
  const warning = problem !== "" && html`<p class="notice error" role="alert">${problem}</p>`;
  if (step !== null) {
    const enrol = step.kind === "enrol" && html`<p>Scan this code with an authenticator app on your phone. Delete older entries for this console in the app first: only the newest code works. You need the app about once a week.</p><img class="qr" alt="QR code for the authenticator app" src="${step.qrImage}"><p>Without a camera, enter this key in the app: <code>${step.secret}</code></p>`;
    return html`<main class="sign-in"><h1>Access console</h1>${warning}${enrol}<form data-form="code"><label>Code of your authenticator app<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required autofocus></label><button class="primary">Continue</button><button type="button" data-do="signOut">Cancel</button></form></main>`;
  }
  const address = site === null && html`<label>Project URL of the access service<input name="url" type="url" placeholder="https://abcdefgh.supabase.co" required></label><label>Publishable key<input name="key" placeholder="sb_publishable_…" required></label>`;
  return html`<main class="sign-in"><h1>Access console</h1><p class="soft">For super admins of Oracle CPQ BML Workbench.</p>${warning}<form data-form="signIn">${address}<label>Email<input name="email" type="email" autocomplete="username" value="${email}" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><p class="soft">You stay signed in on this computer for 7 days. Use Sign out on a computer that others use.</p><button class="primary">Sign in</button>${site !== null && html`<button type="button" data-do="otherService">Use another service</button>`}</form></main>`;
}

// ---- Overview

const DAY_MS = 24 * 60 * 60_000;
const COUNT_COLUMNS = ["Active minutes", "Actions", "Failed", "Refused", "Typed", "AI", "Large insert", "AI share", "Deleted lines", "Created", "Edited", "Deleted", "Generations"];
const countCells = (sum: Counts): Html =>
  html`${[sum.activeMinutes, sum.actions, sum.failed, sum.refused, sum.typedLines, sum.aiLines, sum.largeInsertLines].map((count) => html`<td class="number">${number(count)}</td>`)}<td class="number">${aiShare(sum)}</td>${[sum.deletedLines, sum.created, sum.edited, sum.deleted, sum.generations].map((count) => html`<td class="number">${number(count)}</td>`)}`;

function warningRow(warning: Warning): Html {
  const buttons = warning.kind === "differentKey"
    ? html`<button type="button" data-do="answerKey" data-id="${warning.installationId}" data-same="yes">Same computer</button> <button type="button" data-do="answerKey" data-id="${warning.installationId}" data-same="no">Another computer</button>`
    : warning.kind === "new" ? html`<button type="button" data-do="review" data-id="${warning.personId}">Mark as reviewed</button>` : html``;
  return html`<li><span>${warning.text}</span><span class="bar">${buttons}<button type="button" data-do="openPerson" data-id="${warning.personId}">Open person</button></span></li>`;
}

function overview({ data, now, days, events, titles }: View): Html {
  const today = new Date(now).toISOString().slice(0, 10);
  const figure = (label: string, value: string): Html => html`<div class="figure"><strong>${value}</strong><span>${label}</span></div>`;
  const warnings = warningsOf(data);
  const todaySum = sumBy(days.filter(({ day }) => day === today), "day")[0];
  const active = new Set(days.filter((one) => one.day === today && one.activeMinutes + one.actions > 0).map(({ personId }) => personId));
  return html`<div class="figures">${figure("people active today (UTC)", number(active.size))}${figure("people seen in the last 7 days", number(activeSince(data.people, now - 7 * DAY_MS).length))}${figure("people in total", number(data.people.length))}${figure("generations today", number(todaySum?.generations ?? 0))}${figure("refused today", number(todaySum?.refused ?? 0))}</div>
${section(`Warnings (${number(warnings.length)})`, warnings.length === 0 ? html`<p class="soft">Nothing needs your attention.</p>` : html`<ul class="warnings">${warnings.map(warningRow)}</ul>`)}
${section("Refused in the last 7 days", eventTable(data, events, titles, "Nothing was refused."))}
${section("The last 14 days", table(["Day (UTC)", "People", ...COUNT_COLUMNS], sumBy(days, "day").map((sum) => html`<tr><td>${sum.key}</td><td class="number">${number(days.filter((one) => one.day === sum.key).length)}</td>${countCells(sum)}</tr>`), "Nothing was recorded yet."), "Lines and minutes are estimates. A large insert was pasted, or comes from an assistant that did not say so.")}`;
}

// ---- People

function personPage(view: View, person: PersonRecord): Html {
  const { data, now } = view;
  const others = data.people.filter(({ id }) => id !== person.id).sort((a, b) => personTitle(a).localeCompare(personTitle(b)));
  const limit = limitOf(data, person.id);
  const used = data.state.used.find(({ personId }) => personId === person.id);
  const sum = sumBy(view.days.filter(({ personId }) => personId === person.id), "personId")[0];
  const computers = person.computers.map((computer) => html`<section class="card"><div class="head"><h3>${computer.machineName}</h3>${person.computers.length > 1 && html`<button type="button" data-do="split" data-id="${computer.id}" data-name="${computer.machineName}">Split off as another person</button>`}</div>
<dl><dt>Name</dt><dd>${computer.name || "Not entered"}</dd><dt>Email</dt><dd>${computer.email || "Not entered"}</dd><dt>Windows user</dt><dd>${computer.windowsUser}</dd><dt>First and last seen</dt><dd>${time(computer.firstSeenAt)} to ${time(computer.lastSeenAt)}</dd></dl>
${table(["Editor", "Version", "System", "IP address", "First seen", "Last seen", "Key"], computer.installations.map((one) => row(editorName(one.editor), one.extensionVersion, one.osVersion, one.ip ?? "", time(one.firstSeenAt), time(one.lastSeenAt), one.confirmed ? "Known" : html`<strong>Different key</strong> <button type="button" data-do="answerKey" data-id="${one.id}" data-same="yes">Same computer</button> <button type="button" data-do="answerKey" data-id="${one.id}" data-same="no">Another computer</button>`)), "")}
<details><summary>History of names and addresses</summary>${table(["What", "Value", "First seen", "Last seen"], computer.installations.flatMap(({ history }) => history).map((one) => row({ machineName: "Machine name", windowsUser: "Windows user", name: "Name", email: "Email", ip: "IP address" }[one.field], one.value, time(one.firstSeenAt), time(one.lastSeenAt))), "No history.")}</details></section>`);
  return html`<p><button type="button" class="link" data-do="allPeople">← All people</button></p><h2>${personName(person)}</h2>
${!person.reviewed && html`<p class="notice">New: until you review this person, the access for new computers (${LEVEL_NAMES[data.state.settings.accessForNew]}) counts when it is stricter than the rules. <button type="button" data-do="review" data-id="${person.id}">Mark as reviewed</button></p>`}
${person.maybeKnown.length > 0 && html`<p class="notice">May be the same person as ${person.maybeKnown.map((id, at) => html`${at > 0 && ", "}${personLink(data, id)}`)}. They have the same Windows user or email.</p>`}
<dl><dt>AI use</dt><dd>${number(used?.day ?? 0)} today, ${number(used?.month ?? 0)} this month (UTC); ${limit === undefined ? "no limit" : `limit ${limit.day ?? "none"} a day, ${limit.month ?? "none"} a month`}</dd><dt>Last seen</dt><dd>${time(lastSeen(person))}</dd></dl>
<div class="bar"><button type="button" data-do="activityOf" data-id="${person.id}">Show activity</button><button type="button" data-do="accessOf" data-id="${person.id}">Change access</button></div>
<form data-form="person" data-id="${person.id}" class="inline"><label>Group<select name="groupId">${option("", "No group", person.groupId ?? "")}${data.state.groups.map(({ id, name }) => option(id, name, person.groupId ?? ""))}</select></label><button>Save group</button></form>
${others.length > 0 && html`<form data-form="merge" data-id="${person.id}" class="inline"><label>The same person as<select name="into" required><option value="">Choose a person</option>${others.map((other) => option(other.id, personTitle(other), person.maybeKnown[0] ?? ""))}</select></label><button>Merge into that person</button></form>`}
${section("Computers", html`${computers}`)}
${section("The last 14 days", sum === undefined ? html`<p class="soft">Nothing was recorded.</p>` : table(COUNT_COLUMNS, [html`<tr>${countCells(sum)}</tr>`], ""), now === 0 ? "" : "Lines and minutes are estimates.")}`;
}

function people(view: View): Html {
  const { data, search, personId } = view;
  const open = data.people.find(({ id }) => id === personId);
  if (open !== undefined) return personPage(view, open);
  const found = data.people.filter((person) => isMatch(person, search)).sort((a, b) => lastSeen(b).localeCompare(lastSeen(a)));
  const groupOf = (person: PersonRecord): string => data.state.groups.find(({ id }) => id === person.groupId)?.name ?? "";
  return html`<form data-form="search" class="inline"><label>Find by name, email, Windows user, computer or IP address<input name="search" type="search" value="${search}"></label><button>Find</button></form>
${table(["Person", "Computers", "IP address", "Group", "Version", "Last seen", "Status"], found.map((person) => row(personLink(data, person.id), person.computers.map(({ machineName }) => machineName).join(", "), [...new Set(installationsOf(person).map(({ ip }) => ip ?? ""))].filter(Boolean).join(", "), groupOf(person), [...new Set(installationsOf(person).map(({ extensionVersion }) => extensionVersion))].join(", "), time(lastSeen(person)), person.reviewed ? "Reviewed" : "New")), search === "" ? "Nobody uses the extension with the access service yet." : "Nobody matches.")}`;
}

// ---- Activity

function eventTable(data: ConsoleData, events: readonly EventRow[], titles: ActionTitles, empty: string): Html {
  const rows = events.flatMap(({ personId, machineName, confirmed, event }) => {
    const words = eventWords(event, titles);
    return words === null ? [] : [row(time(event.at), personLink(data, personId), confirmed ? machineName : `${machineName} (Different key)`, words.what, words.result, words.script, words.where)];
  });
  return table(["Time", "Person", "Computer", "What", "Result", "Script", "Environment"], rows, empty);
}

const hostLabel = ({ host, names }: ConsoleData["state"]["hosts"][number]): string => (names === null || names.length === 0 ? host : `${names.join(", ")} (${host})`);

function activity({ data, days, events, filter, hasMore, titles }: View): Html {
  const sums = sumBy(days.filter(({ personId }) => filter.personId === "" || personId === filter.personId), "personId");
  return html`<form data-form="filter" class="inline"><label>From<input name="from" type="date" value="${filter.from}" required></label><label>To<input name="to" type="date" value="${filter.to}" required></label>
<label>Person<select name="personId">${option("", "Everyone", filter.personId)}${targetsOf(data).filter(({ who }) => who === "person").map((target) => option(target.id ?? "", targetName(data, target), filter.personId))}</select></label>
<label>Environment<select name="host">${option("", "All", filter.host)}${data.state.hosts.map((one) => option(one.host, hostLabel(one), filter.host))}</select></label>
<label>Kind<select name="type">${([["", "All"], ["action", "Actions"], ["lines", "Changes in scripts"], ["ai", "AI answers"]] as const).map(([value, label]) => option(value, label, filter.type))}</select></label>
<label>Result<select name="result">${([["", "All"], ["done", "Done"], ["failed", "Failed"], ["cancelled", "Cancelled"], ["refused", "Refused"]] as const).map(([value, label]) => option(value, label, filter.result))}</select></label><button class="primary">Show</button></form>
${section("Totals", html`${table(["Person", ...COUNT_COLUMNS], sums.map((sum) => html`<tr><td>${personLink(data, sum.key)}</td>${countCells(sum)}</tr>`), "Nothing was recorded in these days.")}${sums.length > 0 && html`<button type="button" data-do="csvDays">Save days as CSV</button>`}`, "Days in UTC, for all environments and kinds. Lines and minutes are estimates.")}
${section("Entries", html`${eventTable(data, events, titles, "No entry fits. Details are kept for 90 days.")}<div class="bar">${hasMore && html`<button type="button" data-do="moreEvents">Show older entries</button>`}${events.length > 0 && html`<button type="button" data-do="csvEvents">Save all entries as CSV</button>`}</div>`)}`;
}

// ---- Environments

function ruleEditor(data: ConsoleData, { target, host }: NonNullable<View["cell"]>): Html {
  const rule = ruleOf(data.state, target, host);
  const choice = (name: string, label: string, chosen: string, options: readonly (readonly [string, string])[]): Html => html`<label>${label}<select name="${name}">${options.map(([value, text]) => option(value, text, chosen))}</select></label>`;
  const place = host === null ? "all environments" : host;
  return html`<section class="card" id="editor"><h2>${targetName(data, target)}, ${place}</h2><p class="soft">The first rule that says something counts: person, then group, then everyone; and in each the one for this environment before the one for all environments.</p>
<form data-form="rule" data-target="${targetKey(target)}" data-host="${host ?? ""}">${choice("level", "Access", rule?.level ?? "", [["", "No rule"], ...ACCESS_LEVELS.map((level): [string, string] => [level, LEVEL_NAMES[level]])])}
<fieldset><legend>Features</legend><div class="grid">${PERMISSIONS.map((permission) => choice(permission, PERMISSION_NAMES[permission], rule?.permissions[permission] === undefined ? "" : rule.permissions[permission] ? "yes" : "no", [["", "No rule"], ["yes", "Allowed"], ["no", "Not allowed"]]))}</div></fieldset>
<div class="bar"><button class="primary">Save access</button><button type="button" data-do="closeCell">Close</button></div></form></section>`;
}

const LEVEL_CLASS: Readonly<Record<AccessLevel, string>> = { noAccess: "none", readOnly: "read", readWrite: "write" };

function environments({ data, cell, search }: View): Html {
  const targets = targetsOf(data).filter((target) => target.who !== "person" || data.people.some((person) => person.id === target.id && isMatch(person, search)));
  const rows = targets.map((target) => html`<tr><th scope="row">${targetName(data, target)}</th>${gridRow(data, target).map((one) => {
    const isOpen = cell !== null && targetKey(cell.target) === targetKey(target) && cell.host === one.host;
    return html`<td><button type="button" class="cell ${LEVEL_CLASS[one.level]}${isOpen ? " open" : ""}" data-do="openCell" data-target="${targetKey(target)}" data-host="${one.host ?? ""}"><strong>${LEVEL_NAMES[one.level]}</strong><span>${one.decided}${one.isOwn ? ", own rule" : ""}</span>${one.denied.length > 0 && html`<span title="${one.denied.join(", ")}">${counted(one.denied.length, "feature")} off</span>`}</button></td>`;
  })}</tr>`);
  return html`<p class="soft">Each cell shows the access that counts, and which rule decided. Select a cell to change its rule. Environments appear here after someone used them.</p>
${cell !== null && ruleEditor(data, cell)}
<div class="bar"><form data-form="search" class="inline"><label>Find a person<input name="search" type="search" value="${search}"></label><button>Find</button></form><form data-form="host" class="inline"><label>Add a site that nobody used yet<input name="host" placeholder="acme.bigmachines.com" required></label><button>Set access for everyone there</button></form></div>
<div class="scroll"><table class="access"><thead><tr><th scope="col">Who</th><th scope="col">All environments</th>${data.state.hosts.map((one) => html`<th scope="col">${one.names?.join(", ") || one.host}<br><span class="soft">${one.host}</span></th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ---- Groups and limits

function groups({ data }: View): Html {
  const { state, people: all } = data;
  const limitRow = (target: Target): Html => {
    const limit = state.limits.find(({ who, id }) => who === target.who && id === target.id);
    const ids = new Set(audienceOf(data, target).map(({ id }) => id));
    const used = state.used.filter(({ personId }) => ids.has(personId));
    const sum = (period: "day" | "month"): number => used.reduce((total, one) => total + one[period], 0);
    const form = `limit-${targetKey(target)}`;
    return html`<tr><th scope="row">${targetName(data, target)}</th><td><input form="${form}" name="day" type="number" min="0" max="1000000" aria-label="Limit a day" value="${limit?.day ?? ""}" placeholder="None"></td><td><input form="${form}" name="month" type="number" min="0" max="1000000" aria-label="Limit a month" value="${limit?.month ?? ""}" placeholder="None"></td><td class="number">${number(sum("day"))}</td><td class="number">${number(sum("month"))}</td><td><form id="${form}" data-form="limit" data-target="${targetKey(target)}"><button>Save limit</button></form></td></tr>`;
  };
  return html`${section("Groups", html`${table(["Group", "People", ""], state.groups.map(({ id, name }) => html`<tr><td><form data-form="group" data-id="${id}" class="inline"><input name="name" aria-label="Name of the group" maxlength="100" required value="${name}"><button>Rename</button></form></td><td>${all.filter(({ groupId }) => groupId === id).map(personTitle).join(", ") || "Nobody"}</td><td><button type="button" class="danger" data-do="deleteGroup" data-id="${id}" data-name="${name}">Delete</button></td></tr>`), "There are no groups yet.")}<form data-form="group" class="inline"><label>New group<input name="name" maxlength="100" required></label><button class="primary">Add group</button></form>`, "A person is in at most one group. Put people in a group on the People page.")}
${section("AI limits", table(["Who", "Limit a day", "Limit a month", "Used today", "Used this month", ""], targetsOf(data).map(limitRow), ""), "A generation is one answer of an AI button, or one request to an assistant that changes BML files. The limit of a person counts before the one of the group, and that one before everyone's. It is for each person. Leave a field empty for no limit; 0 allows none. Days and months are in UTC.")}`;
}

// ---- Messages and switches

function messages({ data, now }: View): Html {
  const { settings, switches, messages: sent } = data.state;
  const range = (from: string | null, to: string | null): string => (from === null && to === null ? "All versions" : `${from ?? "first"} to ${to ?? "newest"}`);
  return html`${section("Messages", html`${table(["Sent", "To", "Kind", "Title and text", "Ends", "Seen by", ""], sent.map((one) => {
    const audience = audienceOf(data, { who: one.who, id: one.targetId });
    const seen = audience.filter(({ id }) => one.seenBy.includes(id));
    const isOver = one.endsAt !== null && Date.parse(one.endsAt) <= now;
    return row(time(one.createdAt), targetName(data, { who: one.who, id: one.targetId }), one.kind === "important" ? "Important" : "Info", html`<strong>${one.title}</strong><br>${one.text}${one.link !== null && html`<br>${one.link}`}`, one.endsAt === null ? "Never" : `${time(one.endsAt)}${isOver ? " (ended)" : ""}`, html`${number(seen.length)} of ${number(audience.length)}${seen.length > 0 && html`<details><summary>Who</summary>${seen.map(personTitle).join(", ")}</details>`}`, html`<button type="button" class="danger" data-do="deleteMessage" data-id="${one.id}" data-name="${one.title}">Delete</button>`);
  }), "No message was sent yet.")}
<form data-form="message"><div class="grid"><label>To<select name="target">${targetOptions(data, "everyone:")}</select></label><label>Kind<select name="kind">${option("info", "Info: a row in the CPQ Explorer", "info")}${option("important", "Important: also one notification", "info")}</select></label><label>Ends (your time, optional)<input name="endsAt" type="datetime-local"></label><label>Link (optional)<input name="link" type="url" pattern="https://.*" placeholder="https://"></label></div><label>Title<input name="title" maxlength="100" required></label><label>Text<textarea name="text" maxlength="2000" rows="3" required></textarea></label><button class="primary">Send message</button></form>`, "A message is plain text. It cannot be changed after it was sent; delete it and send another.")}
${section("Switches", html`${table(["Feature", "Versions", "Reason that the user sees", ""], switches.map((one) => row(PERMISSION_NAMES[one.permission], range(one.fromVersion, one.toVersion), one.reason, html`<button type="button" data-do="deleteSwitch" data-id="${one.id}" data-name="${PERMISSION_NAMES[one.permission]}">Switch on again</button>`)), "Nothing is switched off.")}
<form data-form="switch"><div class="grid"><label>Feature<select name="permission">${PERMISSIONS.map((permission) => option(permission, PERMISSION_NAMES[permission], ""))}</select></label><label>From version (optional)<input name="fromVersion" pattern="[0-9]+\\.[0-9]+\\.[0-9]+" placeholder="0.1.129"></label><label>To version (optional)<input name="toVersion" pattern="[0-9]+\\.[0-9]+\\.[0-9]+" placeholder="0.1.130"></label></div><label>Reason that the user sees<input name="reason" maxlength="200" required></label><button class="primary">Switch off for everyone</button></form>`, "Switches a feature off for everyone, also for people who are allowed to use it.")}
${section("Versions and new computers", html`<form data-form="settings"><div class="grid"><label>Minimum version (optional)<input name="minimumVersion" pattern="[0-9]+\\.[0-9]+\\.[0-9]+" placeholder="0.1.129" value="${settings.minimumVersion ?? ""}"></label><label>Access for new computers<select name="accessForNew">${ACCESS_LEVELS.map((level) => option(level, LEVEL_NAMES[level], settings.accessForNew))}</select></label></div><button class="primary">Save settings</button></form>`, "Below the minimum version every call to CPQ and every AI button is refused with “Please update”. Versions up to 0.1.128 do not ask the access service, so nothing here stops them.")}`;
}

// ---- Change log

const changeLog = ({ data, log, hasMore }: View): Html =>
  html`<p class="soft">Every change that a super admin made. Nobody can change this list.</p>${table(["Time", "Super admin", "Change", ""], log.map((one) => row(time(one.at), one.email, logText(data, one), html`<details><summary>Details</summary><pre>${JSON.stringify(one.details, null, 2)}</pre></details>`)), "Nothing was changed yet.")}${hasMore && html`<button type="button" data-do="moreLog">Show older changes</button>`}`;

const BODIES: Readonly<Record<PageId, (view: View) => Html>> = { overview, people, activity, environments, groups, messages, log: changeLog };

export function consolePage(view: View, notice: { text: string; isError: boolean } | null): Html {
  const nav = (Object.keys(PAGES) as PageId[]).map((page) => html`<button type="button" data-do="page" data-page="${page}"${page === view.page && html` aria-current="page"`}>${PAGES[page]}</button>`);
  return html`<header><strong>Access console</strong><div class="bar"><span class="soft">Loaded ${time(new Date(view.now).toISOString())}</span><button type="button" data-do="reload">Refresh</button><button type="button" data-do="signOut">Sign out</button></div></header><nav aria-label="Pages">${nav}</nav>
<main><h1 tabindex="-1">${PAGES[view.page]}</h1><div role="status">${notice !== null && html`<p class="notice ${notice.isError ? "error" : "done"}">${notice.text}</p>`}</div>${BODIES[view.page](view)}</main>`;
}
