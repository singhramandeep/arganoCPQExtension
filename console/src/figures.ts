// The figures of the dashboard: percentages, comparisons and the hours saved. What is counted, and how, is decided by
// admin_dashboard in the database; the definitions are in GLOSSARY.md. Nothing here ranks people.

import { actionName, type ActionTitles } from "../../src/shared/activity-words.ts";
import { PERMISSION_NAMES } from "../../src/shared/access.ts";
import { addDays, indiaDay, mondayOf } from "../../src/shared/india-time.ts";
import { COMMAND_ACTIONS, PAGE_ACTIONS, TOOL_ACTIONS } from "../../src/shared/permissions.ts";
import { PERMISSIONS, type PermissionId, type ReasonCode } from "../../src/shared/service-contract.ts";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export interface Slot { start: string; people: number; typed: number; ai: number; large: number; deployed: number; deployFailed: number }
export interface Share { passed: number; all: number }
export interface ActionCount { action: string; done: number; failed: number; refused: number; people: number; counted: number }
export interface CustomerRow { customer: string; people: number; scripts: number; typed: number; ai: number; large: number; saved: number; deployed: number; deployedProd: number; deployFailed: number }
export interface Path { changed: number; validated: number; saved: number; deployed: number }

/** The answer of admin_dashboard for one period. What needs single entries is null when the period is older than the details that are kept. */
export interface Dashboard {
  hasDetails: boolean;
  known: number;
  people: number | null;
  typed: number;
  ai: number;
  aiDeleted: number;
  large: number;
  saved: number;
  deployed: number;
  deployedProd: number;
  deployFailed: number;
  slots: Slot[];
  pace: { lines: number; minutes: number };
  actions: ActionCount[] | null;
  customers: CustomerRow[] | null;
  path: Path | null;
  stopped: { step: number; reason: ReasonCode | null; count: number }[] | null;
  firstTime: Share | null;
  firstTimeSlots: (Share & { start: string })[] | null;
  firstTimeCustomers: (Share & { customer: string })[] | null;
  editToDeploy: { count: number; minutes: number | null } | null;
}

/** The days of a period that ends today in India, or of the one before it. */
export function rangeOf(days: Period, now: number, back = 0): { from: string; to: string; step: "day" | "week" } {
  const to = addDays(indiaDay(now), -days * back);
  return { from: addDays(to, 1 - days), to, step: days === 90 ? "week" : "day" };
}

/** Every day or week of the period, also those without work. A first week that is not whole is left out: it would look like a slump. */
export function fullSlots(slots: readonly Slot[], { from, to, step }: ReturnType<typeof rangeOf>): Slot[] {
  const found = new Map(slots.map((slot) => [slot.start, slot]));
  const all: Slot[] = [];
  const monday = mondayOf(from);
  for (let start = step !== "week" ? from : monday === from ? monday : addDays(monday, 7); start <= to; start = addDays(start, step === "week" ? 7 : 1)) {
    all.push(found.get(start) ?? { start, people: 0, typed: 0, ai: 0, large: 0, deployed: 0, deployFailed: 0 });
  }
  return all;
}

/** Null without a whole, because 0% would be a claim. */
export const percent = (part: number, whole: number): number | null => (whole === 0 ? null : Math.round((part / whole) * 100));

export const passRate = (share: Share | null): number | null => (share === null ? null : percent(share.passed, share.all));
export const failRate = ({ deployed, deployFailed }: Pick<Dashboard, "deployed" | "deployFailed">): number | null => percent(deployFailed, deployed + deployFailed);
/** AI / (Typed + AI + Large insert), as everywhere in the console. */
export const aiRate = ({ typed, ai, large }: Pick<Dashboard, "typed" | "ai" | "large">): number | null => percent(ai, typed + ai + large);

export interface Change { text: string; isWorse: boolean }

/** Compares with the period before. Null when one of both is not known, or when nobody used the extension then. */
export function changeOf(now: number | null, before: number | null, days: Period, unit: string, moreIsGood: boolean | null): Change | null {
  if (now === null || before === null) return null;
  const by = Math.round(now - before);
  if (by === 0) return { text: `same as the ${days} days before`, isWorse: false };
  const count = Math.abs(by);
  return { text: `${by > 0 ? "up" : "down"} ${count.toLocaleString("en-US")}${unit === "" ? "" : ` ${unit}${count === 1 ? "" : "s"}`} on the ${days} days before`, isWorse: moreIsGood !== null && by > 0 !== moreIsGood };
}

// ---- Hours saved, an estimate

/** Minutes for each action, minutes to write a line by hand (null: measured), and the share of the time saved in percent. */
export interface Assumptions { validate: number; send: number; search: number; review: number; document: number; line: number | null; share: number }
export type AssumptionKey = keyof Assumptions;

const ESTIMATED: readonly { key: Exclude<AssumptionKey, "line" | "share">; name: string; actions: readonly string[] }[] = [
  { key: "validate", name: "Validate from the editor", actions: ["validateOnServer"] },
  { key: "send", name: "Save or Deploy", actions: ["saveToServer", "deployToServer"] },
  { key: "search", name: "BML Search", actions: ["bmlSearch.search"] },
  { key: "review", name: "Review Script", actions: ["reviewScript"] },
  { key: "document", name: "Developer document", actions: ["createDeveloperDocument"] },
];

const ENOUGH_LINES = 500;
/** Minutes to write a line by hand, from hours without AI. With few lines it says little, so then it is 1. */
export function measuredPace({ lines, minutes }: Dashboard["pace"]): { minutes: number; isMeasured: boolean } {
  if (lines < ENOUGH_LINES || minutes === 0) return { minutes: 1, isMeasured: false };
  return { minutes: Math.round(Math.min(3, Math.max(0.2, minutes / lines)) * 100) / 100, isMeasured: true };
}

/** The estimate is shown as a range: from half to the full amount. */
export const lowestOf = (total: number): number => total / 2;

export interface Estimate {
  rows: { key: AssumptionKey; name: string; count: number; hours: number }[];
  aiLines: number;
  aiHours: number;
  /** The full amount; the page shows the range from half of it. */
  total: number;
}

export function estimateOf(data: Pick<Dashboard, "actions" | "ai" | "aiDeleted" | "pace">, assumed: Assumptions): Estimate {
  const rows = ESTIMATED.map(({ key, name, actions }) => {
    const count = (data.actions ?? []).filter(({ action }) => actions.includes(action)).reduce((sum, { counted }) => sum + counted, 0);
    return { key, name, count, hours: (count * assumed[key]) / 60 };
  });
  const aiLines = Math.max(0, data.ai - data.aiDeleted);
  const aiHours = (aiLines * (assumed.line ?? measuredPace(data.pace).minutes) * (assumed.share / 100)) / 60;
  return { rows, aiLines, aiHours, total: rows.reduce((sum, { hours }) => sum + hours, 0) + aiHours };
}

// ---- Features

const ACTIONS: Readonly<Record<string, { permission: PermissionId | null }>> = { ...COMMAND_ACTIONS, ...PAGE_ACTIONS, ...TOOL_ACTIONS };
/** What the extension does by itself is not use of a feature. */
const BY_ITSELF = new Set(["autoValidate"]);

export interface FeatureRow { name: string; done: number; people: number }

/** The features by use, and the parts of the access rules that nobody used. */
export function featuresOf(actions: readonly ActionCount[], titles: ActionTitles): { used: FeatureRow[]; unused: string[] } {
  const used = actions.filter(({ action, done }) => done > 0 && !BY_ITSELF.has(action)).map(({ action, done, people }) => ({ name: actionName(action, titles), done, people }));
  const permissions = new Set(actions.filter(({ done }) => done > 0).map(({ action }) => (Object.hasOwn(ACTIONS, action) ? ACTIONS[action]?.permission : null)));
  // These two are about how something is used, and no action has them.
  const unused = PERMISSIONS.filter((one) => one !== "changeProduction" && one !== "aiWritesBml" && !permissions.has(one));
  return { used: used.sort((a, b) => b.done - a.done || a.name.localeCompare(b.name)), unused: unused.map((one) => PERMISSION_NAMES[one]) };
}

/** Where libraries stopped: the reasons of one step, in words, the most common first. */
export function stoppedAt(data: Dashboard, step: number, words: (reason: ReasonCode) => string): string {
  const list = (data.stopped ?? []).filter((one) => one.step === step && one.reason !== null).sort((a, b) => b.count - a.count).slice(0, 2);
  return list.map(({ reason, count }) => `${words(reason as ReasonCode)} (${count.toLocaleString("en-US")})`).join(", ");
}
