// The Dashboard, and the same figures on two pages of paper for managers. The five questions, in this order: is it used, does
// work reach CPQ, how much is written with AI, does quality improve, what needs attention.

import { reasonWords } from "../../src/shared/activity-words.ts";
import { indiaDay } from "../../src/shared/india-time.ts";
import { activeChart, barCell, number, pathChart, spark, writtenChart } from "./charts.ts";
import {
  aiRate, changeOf, estimateOf, failRate, featuresOf, fullSlots, lowestOf, measuredPace, passRate, percent, rangeOf, stoppedAt,
  type Assumptions, type Change, type Dashboard, type Estimate,
} from "./figures.ts";
import { html, type Html } from "./html.ts";
import { dayText, inboxOf } from "./model.ts";
import { button } from "./parts.ts";
import type { View } from "./view.ts";

const ONLY_LIBRARIES = "Libraries only. Configuration scripts and deploys made in CPQ itself are not included.";
/** So many customers fit on the second page. */
const ON_PAPER = 6;
const LINE_KEYS = html`<div class="keys"><span class="key typed">Typed</span><span class="key ai">AI</span><span class="key pasted">Large inserts</span></div>`;
export const lineKeys = LINE_KEYS;

const hasProduction = ({ data }: View): boolean => data.state.sites.some(({ type }) => type === "PROD");
const share = (value: number | null): string => (value === null ? "–" : `${value}%`);
const changeText = (change: Change | null): Html | false => change !== null && html`<span class="small ${change.isWorse ? "worse" : "soft"}">${change.text}</span>`;
const hoursText = (minutes: number | null): string => (minutes === null ? "–" : minutes < 90 ? `${minutes} min` : minutes < 2_880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1_440)} days`);

interface Shown {
  now: Dashboard;
  /** Null when nobody used the extension then, so that a first month is not "up". */
  before: Dashboard | null;
  estimate: Estimate;
}
function shownOf(view: View): Shown | null {
  if (view.figures === null) return null;
  const { now, before } = view.figures;
  return { now, before: before.known === 0 ? null : before, estimate: estimateOf(now, view.data.state.settings.assumptions) };
}

function headline(view: View, { now }: Shown): string {
  const people = view.customer === "" ? `${number(now.people ?? 0)} of ${number(now.known)} people used the extension in the last ${view.period} days.` : `${number(now.people ?? 0)} ${now.people === 1 ? "person" : "people"} worked for ${view.customer} in the last ${view.period} days.`;
  return `${people} ${number(now.deployed)} ${now.deployed === 1 ? "deploy" : "deploys"} reached CPQ${hasProduction(view) ? `, ${number(now.deployedProd)} of them on production` : ""}.`;
}

function customersTable(view: View, { now }: Shown, width: number, isPaper: boolean): Html {
  const list = [...(now.customers ?? [])].sort((a, b) => b.deployed - a.deployed || b.scripts - a.scripts);
  if (list.length === 0) return html`<p class="soft">No work for a customer was recorded in this period.</p>`;
  const most = Math.max(...list.map(({ deployed }) => deployed));
  const passed = new Map((now.firstTimeCustomers ?? []).map((one) => [one.customer.toLowerCase(), one]));
  const shown = isPaper ? list.slice(0, ON_PAPER) : list;
  return html`<div class="scroll"><table class="customers"><thead><tr><th scope="col">Customer</th><th scope="col">Deploys</th>${hasProduction(view) && html`<th scope="col" class="n">On production</th>`}<th scope="col" class="n">Scripts changed</th><th scope="col" class="n">First-time pass</th></tr></thead><tbody>${shown.map((one) => html`<tr><td>${isPaper || view.customer !== "" ? one.customer : button(one.customer, "customer", { customer: one.customer }, "text")}</td><td>${barCell(one.deployed, most, width)} <b>${number(one.deployed)}</b></td>${hasProduction(view) && html`<td class="n">${number(one.deployedProd)}</td>`}<td class="n">${number(one.scripts)}</td><td class="n">${share(passRate(passed.get(one.customer.toLowerCase()) ?? null))}</td></tr>`)}</tbody></table></div>${list.length > shown.length && html`<p class="note">And ${list.length - shown.length} more customers with fewer deploys.</p>`}`;
}

/** An empty field for the minutes of a line means: use what was measured. */
export function assumptionsOf(field: (name: string) => string): Assumptions {
  const count = (name: string): number => Math.max(0, Number(field(name)) || 0);
  return { validate: count("validate"), send: count("send"), search: count("search"), review: count("review"), document: count("document"), line: field("line") === "" ? null : count("line"), share: Math.min(100, count("share")) };
}
export const rangeText = ({ total }: Estimate): string => (total < 1 ? "Less than 1 hour" : total < 1.5 ? "About 1 hour" : `${number(lowestOf(total))} to ${number(total)} hours`);
export const hoursCell = (hours: number): string => hours.toLocaleString("en-US", { maximumFractionDigits: hours < 10 ? 1 : 0 });

function estimateTable(view: View, { now, estimate }: Shown, isPaper: boolean): Html {
  const assumed = view.data.state.settings.assumptions;
  const pace = measuredPace(now.pace);
  const input = (name: keyof Assumptions, label: string): Html => {
    const value = assumed[name];
    return isPaper ? html`${value ?? pace.minutes}` : html`<input class="minutes" type="number" min="0" max="${name === "share" ? 100 : name === "line" ? 60 : 480}" step="any" name="${name}" value="${value ?? ""}"${name === "line" && html` placeholder="${pace.minutes}"`} aria-label="${label}">`;
  };
  const source = assumed.line !== null ? "set by hand" : pace.isMeasured ? "measured here, in hours without AI" : "a guess of 1, until 500 lines were typed in hours without AI";
  return html`<div class="scroll"><table><thead><tr><th scope="col">Successful action</th><th scope="col" class="n">Counted</th><th scope="col" class="n">Minutes each</th><th scope="col" class="n">Hours</th></tr></thead><tbody>${estimate.rows.map(({ key, name, count, hours }) => html`<tr><td>${name}</td><td class="n">${number(count)}</td><td class="n">${input(key, `Minutes for ${name}`)}</td><td class="n" data-hours="${key}">${hoursCell(hours)}</td></tr>`)}<tr><td>AI code, added minus deleted</td><td class="n">${number(estimate.aiLines)} ${estimate.aiLines === 1 ? "line" : "lines"}</td><td class="n">${input("line", "Minutes to write a line by hand")}</td><td class="n" data-hours="ai">${hoursCell(estimate.aiHours)}</td></tr></tbody></table></div>
<p class="note">AI code: lines added by AI minus lines deleted by AI, times the minutes to write a line by hand (${source}), times the share of the time saved: ${input("share", "Share of the time saved, in percent")}%. The rest of the time goes into reading, correcting and testing. People could also use an AI assistant without the extension.</p>
<p class="note">Repeats on the same script within 10 minutes count once. Failed actions do not count. The range goes from half to the full amount. Lines are estimates too.</p>`;
}

export function dashboard(view: View): Html {
  const shown = shownOf(view);
  if (shown === null) return html`<p class="soft">Loading…</p>`;
  const { now, before, estimate } = shown;
  const { period } = view;
  const inbox = inboxOf(view.data, view.now);
  const [ai, aiBefore] = [aiRate(now), before === null ? null : aiRate(before)];
  const features = featuresOf(now.actions ?? [], view.titles);
  const top = features.used.slice(0, 8);
  const featureRow = (most: number) => ({ name, done, people }: (typeof top)[number]): Html => html`<tr><td>${name}</td><td>${barCell(done, most, 90)}</td><td class="n">${number(done)}</td><td class="n soft">${number(people)}</td></tr>`;
  const most = Math.max(1, ...top.map(({ done }) => done));
  const lines = now.typed + now.ai + now.large;
  const passes = (now.firstTimeSlots ?? []).filter(({ all }) => all > 0).map((one) => percent(one.passed, one.all) ?? 0);
  const fails = now.slots.filter((one) => one.deployed + one.deployFailed > 0).map((one) => failRate(one) ?? 0);
  const quality = (name: string, value: string, change: Change | null, more: Html): Html => html`<tr><td>${name}<br>${changeText(change)}</td><td>${value}</td><td>${more}</td></tr>`;
  return html`<section class="lead"><div><p class="big">${headline(view, shown)}</p></div><div><h2>Needs attention</h2>${inbox.length === 0 ? html`<p class="soft">Nothing needs your attention.</p>` : html`<ul class="todo">${inbox.slice(0, 3).map(({ title, isBad }) => html`<li class="${isBad ? "bad" : ""}">${title}</li>`)}</ul>${button(`Open the Inbox (${inbox.length})`, "page", { page: "inbox" }, "text small")}`}</div></section>
<section class="band"><div class="head"><h2>Path to CPQ</h2><span class="soft small">${ONLY_LIBRARIES}</span></div><div class="scroll" data-chart="path"></div></section>
<section class="pair"><div><div class="head"><h2>Active people</h2>${period === 90 ? html`<div class="keys"><span class="key now">This period</span><span class="key was">Period before</span></div>` : html`<span class="soft small">Each day</span>`}</div><div class="fig"><span class="big">${share(percent(now.people ?? 0, now.known))}</span><span>${number(now.people ?? 0)} of ${number(now.known)} people seen in 90 days</span>${changeText(changeOf(now.people, before?.people ?? null, period, "", true))}</div><div data-chart="active"></div></div>
<div><div class="head"><h2>Customers</h2>${view.customer === "" && html`<span class="soft small">Select one to see only its work</span>`}</div>${customersTable(view, shown, 64, false)}${!hasProduction(view) && html`<p class="note">No site is marked as production yet. ${button("Set the types of the sites", "page", { page: "environments" }, "text")} to see what reaches production.</p>`}</div></section>
<section class="pair"><div><div class="head"><h2>Who writes the code</h2>${LINE_KEYS}</div><div class="fig"><span class="big">${ai === null ? "No lines" : `${ai}% AI`}</span>${lines > 0 && html`<span>${number(now.ai)} of ${number(lines)} lines</span>`}${changeText(changeOf(ai, aiBefore, period, "point", null))}</div><div data-chart="written"></div></div>
<div><h2>Quality</h2><table class="quality"><tbody>${quality("First-time pass", share(passRate(now.firstTime)), changeOf(passRate(now.firstTime), passRate(before?.firstTime ?? null), period, "point", true), spark(passes))}${quality("Failed deploys", share(failRate(now)), changeOf(failRate(now), before === null ? null : failRate(before), period, "point", false), spark(fails))}${quality("Edit to deploy", hoursText(now.editToDeploy?.minutes ?? null), null, html`<span class="soft small">Median, libraries</span>`)}</tbody></table><p class="note">First-time pass: the first validation after a change succeeds. Edit to deploy: changes are known by the hour, so it can be up to an hour too long.</p></div></section>
<section class="pair turn"><div><div class="head"><h2>Features used</h2><span class="soft small">Times, and people</span></div>${top.length === 0 ? html`<p class="soft">Nothing was used in this period.</p>` : html`<table><tbody>${top.map(featureRow(most))}</tbody></table>${features.used.length > top.length && html`<details><summary>${features.used.length - top.length} more</summary><table><tbody>${features.used.slice(top.length).map(featureRow(most))}</tbody></table></details>`}`}${view.customer === "" && features.unused.length > 0 && html`<p class="note">Nobody used: ${features.unused.join(", ")}.</p>`}</div>
<div><div class="head"><h2>Hours saved (estimate)</h2><span class="soft small">Not measured: based on the assumptions below</span></div><div class="fig"><span class="big" data-range>${rangeText(estimate)}</span></div><details open><summary>How it is calculated</summary><form data-form="assumptions">${estimateTable(view, shown, false)}<p class="note"><button class="btn">Save these numbers</button></p></form></details></div></section>`;
}

/** The charts of the Dashboard need the width of their place, so main.ts asks for them after the page is drawn. */
export function dashboardChart(view: View, kind: string, width: number): Html {
  const shown = shownOf(view);
  if (shown === null) return html``;
  const { now } = shown;
  const range = rangeOf(view.period, view.now);
  const slots = fullSlots(now.slots, range);
  const isWeekly = range.step === "week";
  if (kind === "active") return activeChart(slots, isWeekly ? fullSlots(view.figures?.before.slots ?? [], rangeOf(view.period, view.now, 1)) : null, width);
  if (kind === "written") return writtenChart(slots, isWeekly, width);
  return pathChart(now.path ?? { changed: 0, validated: 0, saved: 0, deployed: 0 }, [0, 1, 2].map((step) => stoppedAt(now, step, reasonWords)), Math.max(620, width));
}

/** Two A4 pages for managers: no names of people, addresses or scripts. */
export function report(view: View): Html {
  const shown = shownOf(view);
  if (shown === null) return html``;
  const { now, before, estimate } = shown;
  const { period } = view;
  const range = rangeOf(period, view.now);
  const slots = fullSlots(now.slots, range);
  const inbox = inboxOf(view.data, view.now);
  const bad = inbox.filter(({ isBad }) => isBad).length;
  const head = (page: number): Html => html`<header><h1>BML Workbench, last ${period} days${view.customer !== "" && `, ${view.customer}`}</h1><span class="soft">${dayText(range.from)} to ${dayText(indiaDay(view.now))}, IST. Page ${page} of 2</span></header>`;
  const answer = (question: string, value: string, more: string, change: Change | null, last = ""): Html => html`<tr><td>${question}</td><td>${value}</td><td>${more}${change !== null && html`, ${changeText(change)}`}${last}</td></tr>`;
  return html`<div class="sheet">${head(1)}<p class="big">${headline(view, shown)}</p><h2>Five answers</h2><table class="answers"><tbody>
${answer("Is it being adopted?", share(percent(now.people ?? 0, now.known)), `${number(now.people ?? 0)} of ${number(now.known)} people were active`, changeOf(now.people, before?.people ?? null, period, "", true))}
${answer("How much work reaches CPQ?", number(now.deployed), `deploys${hasProduction(view) ? `, ${number(now.deployedProd)} on production` : ""}`, changeOf(now.deployed, before?.deployed ?? null, period, "", true))}
${answer("How much is written with AI?", share(aiRate(now)), `${number(now.ai)} lines by AI, ${number(now.typed)} typed`, changeOf(aiRate(now), before === null ? null : aiRate(before), period, "point", null))}
${answer("Is quality improving?", share(passRate(now.firstTime)), "pass the first validation", changeOf(passRate(now.firstTime), passRate(before?.firstTime ?? null), period, "point", true), `; ${share(failRate(now))} of the deploys failed`)}
${answer("What needs attention?", number(inbox.length), `open ${inbox.length === 1 ? "point" : "points"}, ${bad} about production or security`, null)}</tbody></table>
<h2>Path to CPQ</h2><div class="band">${pathChart(now.path ?? { changed: 0, validated: 0, saved: 0, deployed: 0 }, [], 640)}</div><p class="note">${ONLY_LIBRARIES}</p></div>
<div class="sheet">${head(2)}<h2>Who writes the code</h2>${LINE_KEYS}${writtenChart(slots, range.step === "week", 660, 150)}<h2>Customers</h2>${customersTable(view, shown, 160, true)}<h2>Hours saved (estimate): ${rangeText(estimate).toLowerCase()}</h2>${estimateTable(view, shown, true)}</div>`;
}
