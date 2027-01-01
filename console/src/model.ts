// What the console knows and works out. What a rule means is decided by src/shared/access.ts, the same code as in the extension.

import { levelDecision, permissionDecision, PERMISSION_NAMES, type Decision } from "../../src/shared/access.ts";
import { eventWords, reasonWords, type ActionTitles } from "../../src/shared/activity-words.ts";
import { indiaDay } from "../../src/shared/india-time.ts";
import { PERMISSIONS, type AccessLevel, type AccessRule, type ActivityEvent, type DayTotal, type EditorId, type PermissionId, type ReasonCode, type RuleWho } from "../../src/shared/service-contract.ts";
import { compareVersions } from "../../src/shared/versions.ts";
import type { Assumptions } from "./figures.ts";

export interface HistoryRecord {
  field: "machineName" | "windowsUser" | "name" | "email" | "ip";
  value: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface InstallationRecord {
  id: string;
  /** False while the warning Different key is open. */
  confirmed: boolean;
  editor: EditorId;
  extensionVersion: string;
  osVersion: string;
  ip: string | null;
  droppedEvents: number;
  firstSeenAt: string;
  lastSeenAt: string;
  history: HistoryRecord[];
}

export interface ComputerRecord {
  id: string;
  machineName: string;
  windowsUser: string;
  name: string;
  email: string;
  firstSeenAt: string;
  lastSeenAt: string;
  installations: InstallationRecord[];
}

export interface PersonRecord {
  id: string;
  groupId: string | null;
  reviewed: boolean;
  createdAt: string;
  /** People with the same Windows user or email. */
  maybeKnown: string[];
  computers: ComputerRecord[];
}

export interface RuleRecord {
  who: RuleWho;
  id: string | null;
  host: string | null;
  level: AccessLevel | null;
  permissions: Partial<Record<PermissionId, boolean>>;
}

export interface LimitRecord {
  who: RuleWho;
  id: string | null;
  day: number | null;
  month: number | null;
}

export interface SwitchRecord {
  id: string;
  permission: PermissionId;
  fromVersion: string | null;
  toVersion: string | null;
  reason: string;
}

export interface MessageRecord {
  id: string;
  who: RuleWho;
  targetId: string | null;
  kind: "info" | "important";
  title: string;
  text: string;
  link: string | null;
  endsAt: string | null;
  createdAt: string;
  seenBy: string[];
}

export interface StateRecord {
  settings: { accessForNew: AccessLevel; minimumVersion: string | null; assumptions: Assumptions };
  groups: { id: string; name: string }[];
  rules: RuleRecord[];
  limits: LimitRecord[];
  used: { personId: string; day: number; month: number }[];
  switches: SwitchRecord[];
  messages: MessageRecord[];
  hosts: { host: string; names: string[] | null }[];
  sites: SiteRecord[];
}

export const SITE_TYPES = ["DEV", "TEST", "PROD", "other"] as const;
export type SiteType = (typeof SITE_TYPES)[number];
/** `isSet`: the super admin gave the name of the customer. Otherwise it is the name that people used most, or the address. */
export interface SiteRecord {
  host: string;
  customer: string;
  type: SiteType | null;
  isSet: boolean;
}

/** The last 7 days: scripts whose last deploy to production failed, and days on which someone was refused often. */
export interface InboxRecord {
  failedDeploys: { personId: string; host: string; customer: string; scriptName: string | null; at: string; reason: ReasonCode | null }[];
  refused: { personId: string; day: string; count: number }[];
}

export interface EventRow {
  personId: string;
  machineName: string;
  confirmed: boolean;
  event: ActivityEvent;
}

export interface LogRow {
  id: number;
  at: string;
  email: string;
  action: string;
  details: Record<string, unknown>;
}

export type DayRow = DayTotal & { personId: string };
export interface ConsoleData {
  people: PersonRecord[];
  state: StateRecord;
  inbox: InboxRecord;
}

export interface Target {
  who: RuleWho;
  id: string | null;
}

export const LEVEL_NAMES: Readonly<Record<AccessLevel, string>> = { noAccess: "No access", readOnly: "Read-only", readWrite: "Read and write" };
export const EVERYONE: Target = { who: "everyone", id: null };

/** Every time in the console is in India, whatever the clock of the computer says. */
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export const timeText = (iso: string): string => `${TIME.format(new Date(iso))} IST`;
/** A day such as 2027-01-31, which is one in India already. */
export const dayText = (day: string): string => DAY.format(new Date(`${day}T00:00:00Z`));

/** As a spreadsheet reads it, in India time. */
const sheetTime = (iso: string): string => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

export const siteOf = ({ state }: ConsoleData, host: string): SiteRecord => state.sites.find((site) => site.host === host) ?? { host, customer: host, type: null, isSet: false };

// ---- People

const newestComputer = ({ computers }: PersonRecord): ComputerRecord | undefined => [...computers].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))[0];

/** The typed name of the newest computer that has one, or else the Windows user. */
export function personName(person: PersonRecord | undefined): string {
  if (person === undefined) return "Someone who was merged";
  const named = [...person.computers].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).find(({ name }) => name !== "");
  return named?.name ?? newestComputer(person)?.windowsUser ?? "Unknown";
}

/** Two people can type the same name, so a choice also shows the computer. */
export const personTitle = (person: PersonRecord | undefined): string => {
  const computer = person === undefined ? undefined : newestComputer(person);
  return computer === undefined ? personName(person) : `${personName(person)} (${computer.machineName})`;
};

export const lastSeen = (person: PersonRecord): string => newestComputer(person)?.lastSeenAt ?? person.createdAt;
export const installationsOf = (person: PersonRecord): InstallationRecord[] => person.computers.flatMap(({ installations }) => installations);

/** Finds a person by name, email, Windows user, machine or IP address, also earlier ones. */
export function isMatch(person: PersonRecord, text: string): boolean {
  const wanted = text.trim().toLowerCase();
  const all = person.computers.flatMap((c) => [c.name, c.email, c.windowsUser, c.machineName, ...c.installations.flatMap((i) => [i.ip ?? "", ...i.history.map(({ value }) => value)])]);
  return wanted === "" || all.some((value) => value.toLowerCase().includes(wanted));
}

export function targetName({ people, state }: ConsoleData, { who, id }: Target): string {
  if (who === "everyone") return "Everyone";
  if (who === "group") return `Group ${state.groups.find((group) => group.id === id)?.name ?? "that was deleted"}`;
  return personTitle(people.find((person) => person.id === id));
}

/** Everyone, the groups and the people, in the order of the lists. */
export const targetsOf = ({ people, state }: ConsoleData): Target[] => [
  EVERYONE,
  ...state.groups.map(({ id }): Target => ({ who: "group", id })),
  ...[...people].sort((a, b) => personTitle(a).localeCompare(personTitle(b))).map(({ id }): Target => ({ who: "person", id })),
];

// ---- Access

type Rules = { rules: AccessRule[]; reviewed: boolean; accessForNew: AccessLevel };

/** The same rules as the database sends to the extension of this person. For a group or everyone: what counts without a rule of a person. */
export function accessOf({ people, state }: ConsoleData, { who, id }: Target): Rules {
  const person = who === "person" ? people.find((one) => one.id === id) : undefined;
  const groupId = who === "group" ? id : person?.groupId ?? null;
  const rules = state.rules
    .filter((rule) => rule.who === "everyone" || (rule.who === "group" ? rule.id === groupId : person !== undefined && rule.id === id))
    .map(({ who: ruleWho, host, level, permissions }): AccessRule => ({ who: ruleWho, host, ...(level === null ? {} : { level }), ...(Object.keys(permissions).length === 0 ? {} : { permissions }) }));
  return { rules, reviewed: person?.reviewed ?? true, accessForNew: state.settings.accessForNew };
}

/** Which rule decided: "Everyone, all environments". */
export function decidedBy({ by }: Decision<unknown>): string {
  if (by === null) return "No rule";
  if (by === "new") return "Access for new computers";
  return `${{ person: "Person", group: "Group", everyone: "Everyone" }[by.who]}, ${by.host === null ? "all environments" : "this environment"}`;
}

export const ruleOf = (state: StateRecord, { who, id }: Target, host: string | null): RuleRecord | undefined => state.rules.find((rule) => rule.who === who && rule.id === id && rule.host === host);

export interface Cell {
  host: string | null;
  level: AccessLevel;
  decided: string;
  /** The target has a rule of its own here. */
  isOwn: boolean;
  /** Permissions that are not allowed here. */
  denied: string[];
}

export function gridRow(data: ConsoleData, target: Target): Cell[] {
  const access = accessOf(data, target);
  return [null, ...data.state.hosts.map(({ host }) => host)].map((host) => {
    const level = levelDecision(access, host);
    return {
      host,
      level: level.value,
      decided: decidedBy(level),
      isOwn: ruleOf(data.state, target, host) !== undefined,
      denied: PERMISSIONS.filter((permission) => !permissionDecision(access, permission, host).value).map((permission) => PERMISSION_NAMES[permission]),
    };
  });
}

export function withRule(data: ConsoleData, rule: RuleRecord): ConsoleData {
  const others = data.state.rules.filter((other) => !(other.who === rule.who && other.id === rule.id && other.host === rule.host));
  const isEmpty = rule.level === null && Object.keys(rule.permissions).length === 0;
  return { ...data, state: { ...data.state, rules: isEmpty ? others : [...others, rule] } };
}

/** How many people get another level or permission somewhere, with the real rules of access.ts. */
export function peopleWithOtherAccess(before: ConsoleData, after: ConsoleData): number {
  const all = new Set<string | null>([null, ...[...before.state.hosts, ...after.state.rules].flatMap(({ host }) => (host === null ? [] : [host]))]);
  const shape = (data: ConsoleData, id: string): string => {
    const access = accessOf(data, { who: "person", id });
    return JSON.stringify([...all].map((host) => [levelDecision(access, host).value, PERMISSIONS.map((permission) => permissionDecision(access, permission, host).value)]));
  };
  return before.people.filter(({ id }) => shape(before, id) !== shape(after, id)).length;
}

// ---- Limits, switches, versions

/** The first that exists counts, whole: person, group, everyone. */
export function limitOf({ people, state }: ConsoleData, personId: string): LimitRecord | undefined {
  const groupId = people.find(({ id }) => id === personId)?.groupId ?? null;
  return state.limits.find((limit) => limit.who === "person" && limit.id === personId) ?? state.limits.find((limit) => limit.who === "group" && limit.id === groupId) ?? state.limits.find((limit) => limit.who === "everyone");
}

export function withLimit(data: ConsoleData, limit: LimitRecord): ConsoleData {
  const others = data.state.limits.filter((other) => !(other.who === limit.who && other.id === limit.id));
  return { ...data, state: { ...data.state, limits: limit.day === null && limit.month === null ? others : [...others, limit] } };
}

export const peopleWithOtherLimit = (before: ConsoleData, after: ConsoleData): number =>
  before.people.filter(({ id }) => limitOf(before, id)?.day !== limitOf(after, id)?.day || limitOf(before, id)?.month !== limitOf(after, id)?.month).length;

const VERSION = /^\d+\.\d+\.\d+$/;
export const isVersion = (text: string): boolean => VERSION.test(text);

/** People who use a version in this range on at least one computer. */
export const peopleWithVersion = (people: readonly PersonRecord[], isIn: (version: string) => boolean): number =>
  people.filter((person) => installationsOf(person).some(({ extensionVersion }) => isVersion(extensionVersion) && isIn(extensionVersion))).length;

export const isInRange = (version: string, { fromVersion, toVersion }: Pick<SwitchRecord, "fromVersion" | "toVersion">): boolean =>
  (fromVersion === null || compareVersions(version, fromVersion) >= 0) && (toVersion === null || compareVersions(version, toVersion) <= 0);

export const isOlder = (version: string, than: string): boolean => compareVersions(version, than) < 0;

/** Everyone that a message goes to. */
export const audienceOf = ({ people }: ConsoleData, { who, id }: Target): PersonRecord[] => people.filter((person) => who === "everyone" || (who === "group" ? person.groupId === id : person.id === id));

// ---- Inbox

export interface InboxAction {
  label: string;
  /** What main.ts does, with the values for it. */
  does: string;
  data: Readonly<Record<string, string>>;
}

export interface InboxItem {
  kind: "failedDeploy" | "differentKey" | "refused" | "maybeKnown" | "old" | "limit" | "dropped" | "new" | "notSeen";
  /** A real problem: production or security. */
  isBad: boolean;
  title: string;
  text: string;
  actions: InboxAction[];
}

const DAY_MS = 24 * 60 * 60_000;
const NEARLY = 0.8;
const INBOX_ORDER: readonly InboxItem["kind"][] = ["failedDeploy", "differentKey", "refused", "maybeKnown", "old", "limit", "dropped", "new", "notSeen"];
const listed = (names: readonly string[]): string => (names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

/** What needs attention, the most important first. It goes away when the cause is gone; nothing is dismissed. */
export function inboxOf(data: ConsoleData, now: number): InboxItem[] {
  const { people, state, inbox } = data;
  const titleOf = (id: string): string => personTitle(people.find((person) => person.id === id));
  const open = (id: string): InboxAction => ({ label: "Open person", does: "openPerson", data: { id } });
  const minimum = state.settings.minimumVersion;
  const older = minimum === null ? [] : people.filter((person) => installationsOf(person).some(({ extensionVersion }) => isVersion(extensionVersion) && isOlder(extensionVersion, minimum)));
  const fresh = people.filter(({ reviewed }) => !reviewed);
  const items: InboxItem[] = [
    ...inbox.failedDeploys.map(({ personId, customer, host, scriptName, at, reason }): InboxItem => ({
      kind: "failedDeploy", isBad: true, title: `The last deploy of ${scriptName ?? "a script"} to production failed`,
      text: `${customer} (${host}), ${timeText(at)}, by ${titleOf(personId)}: ${reasonWords(reason ?? "other")}.`, actions: [{ label: "Show activity", does: "activityOf", data: { id: personId, host, result: "failed" } }],
    })),
    ...people.flatMap((person) => person.computers.flatMap(({ machineName, installations }) => installations.filter(({ confirmed }) => !confirmed).map((one): InboxItem => ({
      kind: "differentKey", isBad: true, title: `${machineName} came with a different key`,
      text: `It uses the name of a computer of ${personName(person)}. It is a new installation, or another computer that uses this name. Last address: ${one.ip ?? "not known"}.`,
      actions: [{ label: "Same computer", does: "answerKey", data: { id: one.id, same: "yes" } }, { label: "Another computer", does: "answerKey", data: { id: one.id, same: "no" } }, open(person.id)],
    })))),
    ...inbox.refused.map(({ personId, day, count }): InboxItem => ({
      kind: "refused", isBad: false, title: `${titleOf(personId)} was refused ${count} times in a day`, text: `On ${dayText(day)}. The access may be too strict for the work, or someone tries what they may not do.`,
      actions: [{ label: "Show activity", does: "activityOf", data: { id: personId, result: "refused" } }, { label: "Change access", does: "accessOf", data: { id: personId } }],
    })),
    // Each pair once, also when both are new.
    ...people.flatMap((person, at): InboxItem[] => {
      const known = person.maybeKnown.filter((id) => !people.slice(0, at).some((other) => other.id === id && other.maybeKnown.includes(person.id)));
      return known.length === 0 ? [] : [{ kind: "maybeKnown", isBad: false, title: `${personTitle(person)} may be known already`, text: `The same Windows user or email as ${listed(known.map(titleOf))}.`, actions: [{ label: "Merge", does: "panel", data: { panel: "merge", id: person.id } }, open(person.id)] }];
    }),
    ...(older.length === 0 ? [] : [{ kind: "old", isBad: false, title: `${older.length === 1 ? "1 person has" : `${older.length} people have`} a version below ${minimum}`, text: `${listed(older.map(personTitle))}. Their calls to CPQ are refused until they update.`, actions: [{ label: "Send a message", does: "panel", data: { panel: "message" } }] } satisfies InboxItem]),
    ...state.used.flatMap(({ personId, day, month }): InboxItem[] => {
      const limit = limitOf(data, personId);
      const near = ([["today", day, limit?.day], ["this month", month, limit?.month]] as const).find(([, used, most]) => typeof most === "number" && most > 0 && used >= most * NEARLY);
      return near === undefined ? [] : [{ kind: "limit", isBad: false, title: `${titleOf(personId)} used ${Math.round((near[1] / Number(near[2])) * 100)}% of the AI limit`, text: `${near[1]} of ${near[2]} generations ${near[0]}. It starts again at midnight IST${near[0] === "today" ? "" : " on the first day of the month"}.`, actions: [{ label: "Change limit", does: "panel", data: { panel: "limit", target: `person:${personId}` } }] }];
    }),
    ...people.flatMap((person): InboxItem[] => {
      const dropped = installationsOf(person).reduce((sum, { droppedEvents }) => sum + droppedEvents, 0);
      return dropped === 0 ? [] : [{ kind: "dropped", isBad: false, title: `${dropped.toLocaleString("en-US")} activities of ${personTitle(person)} were lost`, text: "The service could not be reached for too long.", actions: [open(person.id)] }];
    }),
    ...(fresh.length === 0 ? [] : [{
      kind: "new", isBad: false, title: fresh.length === 1 ? "1 new person to review" : `${fresh.length} new people to review`,
      text: `${listed(fresh.map(personTitle))}. Until then the access for new computers (${LEVEL_NAMES[state.settings.accessForNew]}) counts when it is stricter than the rules.`,
      actions: fresh.length === 1 ? [{ label: "Mark as reviewed", does: "review", data: { id: fresh[0]?.id ?? "" } }, open(fresh[0]?.id ?? "")] : [{ label: "Mark all as reviewed", does: "reviewAll", data: {} }, { label: "Show people", does: "page", data: { page: "people" } }],
    } satisfies InboxItem]),
    ...people.filter((person) => now - Date.parse(lastSeen(person)) >= 30 * DAY_MS && now - Date.parse(lastSeen(person)) < 90 * DAY_MS).map((person): InboxItem => ({ kind: "notSeen", isBad: false, title: `${personTitle(person)} was not seen for 30 days`, text: `Last seen ${dayText(indiaDay(lastSeen(person)))}.`, actions: [open(person.id)] })),
  ];
  return items.sort((a, b) => INBOX_ORDER.indexOf(a.kind) - INBOX_ORDER.indexOf(b.kind));
}

// ---- Counts

const COUNTS = ["activeMinutes", "actions", "failed", "refused", "typedLines", "aiLines", "largeInsertLines", "deletedLines", "created", "edited", "deleted", "generations"] as const;
export type Counts = Record<(typeof COUNTS)[number], number>;

/** Adds up the days by person or by day. */
export function sumBy(days: readonly DayRow[], key: "personId" | "day"): (Counts & { key: string })[] {
  const sums = new Map<string, Counts & { key: string }>();
  for (const row of days) {
    const sum = sums.get(row[key]) ?? { key: row[key], ...(Object.fromEntries(COUNTS.map((count) => [count, 0])) as Counts) };
    for (const count of COUNTS) sum[count] += row[count];
    sums.set(row[key], sum);
  }
  return [...sums.values()];
}

/** AI / (Typed + AI + Large insert), as text; empty when there are no lines. It is an estimate. */
export function aiShare({ typedLines, aiLines, largeInsertLines }: Pick<Counts, "typedLines" | "aiLines" | "largeInsertLines">): string {
  const all = typedLines + aiLines + largeInsertLines;
  return all === 0 ? "" : `${Math.round((aiLines / all) * 100)}%`;
}

// ---- CSV

/** A spreadsheet runs a cell that starts with one of these as a formula, and names come from users. */
const safe = (text: string): string => (/^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text);
const cell = (value: string | number): string => `"${(typeof value === "number" ? String(value) : safe(value)).replaceAll('"', '""')}"`;
export const toCsv = (rows: readonly (readonly (string | number)[])[]): string => `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

export const daysCsv = (days: readonly DayRow[], people: readonly PersonRecord[]): string =>
  toCsv([
    ["Day (IST)", "Person", "Computer", "Active minutes (estimate)", "Actions", "Failed", "Refused", "Typed lines (estimate)", "AI lines (estimate)", "Large insert lines (estimate)", "Deleted lines", "Scripts created", "Scripts edited", "Scripts deleted", "Generations"],
    ...days.map((day) => {
      const person = people.find(({ id }) => id === day.personId);
      return [day.day, personName(person), person?.computers.map(({ machineName }) => machineName).join(" ") ?? "", ...COUNTS.map((count) => day[count])];
    }),
  ]);

export const eventsCsv = (rows: readonly EventRow[], people: readonly PersonRecord[], titles: ActionTitles): string =>
  toCsv([
    ["Time (IST)", "Person", "Computer", "What", "Result", "Script", "Environment", "Site", "Seconds", "Editor", "Version"],
    ...rows.flatMap(({ personId, machineName, event }) => {
      const words = eventWords(event, titles);
      if (words === null) return [];
      const host = "host" in event ? event.host ?? "" : "";
      const seconds = event.type === "action" && event.durationMs !== null ? Math.round(event.durationMs / 100) / 10 : "";
      return [[sheetTime(event.at), personName(people.find(({ id }) => id === personId)), machineName, words.what, words.result, words.script, words.where, host, seconds, event.editor, event.version]];
    }),
  ]);

// ---- Change log

const LOG_NAMES: Readonly<Record<string, string>> = {
  setRule: "Changed access", setLimit: "Changed an AI limit", saveGroup: "Saved a group", delete: "Deleted", setPerson: "Changed a person", mergePeople: "Merged two people",
  splitComputer: "Split a computer off", answerDifferentKey: "Answered Different key", setSettings: "Changed the settings", saveSwitch: "Saved a switch", sendMessage: "Sent a message", saveSite: "Saved a site", setAssumptions: "Changed the assumptions for hours saved",
};

/** A change in words. The whole record stays readable below it, so nothing is lost when a word is missing. */
export function logText(data: ConsoleData, { action, details }: LogRow): string {
  const name = LOG_NAMES[action] ?? action;
  const text = (key: string): string => (typeof details[key] === "string" ? (details[key] as string) : "");
  const target = (): string => targetName(data, { who: details.who as RuleWho, id: text("id") || null });
  const person = (key: string): string => targetName(data, { who: "person", id: text(key) });
  switch (action) {
    case "setRule": {
      const level = details.level as AccessLevel | null | undefined;
      const permissions = Object.entries((details.permissions ?? {}) as Partial<Record<PermissionId, boolean>>).map(([permission, isAllowed]) => `${PERMISSION_NAMES[permission as PermissionId] ?? permission}: ${isAllowed ? "allowed" : "not allowed"}`);
      const parts = [...(level === null || level === undefined ? [] : [LEVEL_NAMES[level]]), ...permissions];
      return `${name}: ${target()}, ${text("host") || "all environments"}: ${parts.length === 0 ? "rule removed" : parts.join(", ")}`;
    }
    case "setLimit":
      return `${name}: ${target()}: ${[["day", details.day], ["month", details.month]].filter(([, count]) => typeof count === "number").map(([period, count]) => `${String(count)} a ${String(period)}`).join(", ") || "limit removed"}`;
    case "saveGroup":
      return `${name}: ${text("name")}`;
    case "delete": {
      const was = (details.was ?? {}) as Record<string, unknown>;
      return `${name} the ${text("what")} ${String(was.name ?? was.title ?? was.reason ?? "")}`.trim();
    }
    case "setPerson":
      return `${name}: ${person("id")}, ${details.groupId === null ? "no group" : targetName(data, { who: "group", id: text("groupId") })}, ${details.reviewed === true ? "reviewed" : "new"}`;
    case "mergePeople":
      return `${name}: into ${person("into")}`;
    case "splitComputer":
      return `${name}: from ${person("from")} to ${person("to")}`;
    case "answerDifferentKey":
      return `${name}: ${details.isSame === true ? "the same computer" : "another computer"}`;
    case "setSettings":
      return `${name}: new computers get ${LEVEL_NAMES[details.accessForNew as AccessLevel] ?? ""}, minimum version ${text("minimumVersion") || "none"}`;
    case "saveSwitch":
      return `${name}: ${PERMISSION_NAMES[details.permission as PermissionId] ?? ""}, ${text("reason")}`;
    case "saveSite":
      return `${name}: ${text("host")}, ${text("customer") || "no customer name"}, ${text("type") || "no type"}`;
    case "sendMessage":
      return `${name} to ${target()}: ${text("title")}`;
    default:
      return name;
  }
}
