// Decides alone what the rules of the administrator allow, and with which words something is refused. The mode of an
// environment comes before all of this (read-only.ts). It prevents mistakes; only CPQ itself can really forbid a change.

import type { EnvironmentType } from "./environments.ts";
import { indiaDay } from "./india-time.ts";
import { ACCESS_LEVELS, hostOf, type AccessLevel, type AccessRule, type AccessSnapshot, type AccessSwitch, type GenerationLimits, type PermissionId, type ReasonCode, type RuleWho } from "./service-contract.ts";
import { compareVersions } from "./versions.ts";

export const PERMISSION_NAMES: Readonly<Record<PermissionId, string>> = {
  save: "Save to CPQ",
  deploy: "Deploy to CPQ",
  changeProduction: "Save and Deploy on production",
  commerceOperations: "Commerce operations",
  cancelDeleteTasks: "Cancel and delete CPQ tasks",
  manageCpqUsers: "Manage CPQ users",
  aiExtension: "AI features of the extension",
  aiTools: "BML tools for AI assistants",
  aiWritesBml: "BML code written by AI assistants",
  downloadCode: "Download code",
  bmlSearch: "BML Search",
  documentsZip: "Developer documents and zip files",
};

/** What the access is now, and for which version of the extension. */
export interface AccessState {
  access: AccessSnapshot | null;
  firstStartAt: string;
  lastContactAt: string | null;
  version: string;
  now: number;
}

export interface AccessSite {
  url: string;
  /** "Acme / DEV", for the message. */
  label: string;
  isProduction: boolean;
}

export interface AccessRequest {
  /** All of them are needed. */
  needs: readonly PermissionId[];
  /** What happens on the CPQ site; missing when CPQ is not asked. */
  does?: "read" | "write";
  /** The work belongs to a generation that is counted already, so the AI limit says nothing about it. */
  isCounted?: boolean;
  /** Null when no site is known yet: then only the rules for every environment count. */
  site: AccessSite | null;
}

export interface AccessRefusal {
  reason: Extract<ReasonCode, "minimumVersion" | "switchedOff" | "noAccess" | "readOnly" | "permission" | "offlineProduction" | "generationLimit">;
  text: string;
}

/** These change a CPQ site, so a level stops them too. */
const CHANGES_SITE: ReadonlySet<PermissionId> = new Set(["save", "deploy", "changeProduction", "commerceOperations", "cancelDeleteTasks", "manageCpqUsers"]);
/** A part of these works without CPQ and without AI. What does need one of the two is stopped there. */
const WORKS_LOCALLY: ReadonlySet<PermissionId> = new Set(["bmlSearch", "documentsZip"]);

/** Each use of these is a Generation. */
const GENERATES: ReadonlySet<PermissionId> = new Set(["aiExtension", "aiWritesBml"]);

const OFFLINE_LIMIT_MS = 24 * 60 * 60_000;
const ASK = "Ask your administrator.";

export const changesSite = (permission: PermissionId): boolean => CHANGES_SITE.has(permission);

/** Production needs its own permission on top. */
export const publishNeeds = (action: "save" | "deploy", type: EnvironmentType): PermissionId[] => (type === "prod" ? [action, "changeProduction"] : [action]);

const ORDER: readonly RuleWho[] = ["person", "group", "everyone"];

/** The first rule that says something wins: person, group, everyone, and in each the rule for this environment first. */
function firstRule<T>(rules: readonly AccessRule[], host: string | null, read: (rule: AccessRule) => T | undefined): { value: T; rule: AccessRule } | undefined {
  for (const who of ORDER) {
    for (const wanted of host === null ? [null] : [host, null]) {
      for (const rule of rules) {
        const value = rule.who === who && rule.host === wanted ? read(rule) : undefined;
        if (value !== undefined) return { value, rule };
      }
    }
  }
  return undefined;
}

/** What counts, and which rule said so: null when no rule did, "new" for the access of a computer that nobody reviewed. */
export interface Decision<T> {
  value: T;
  by: AccessRule | "new" | null;
}

const stricter = (a: AccessLevel, b: AccessLevel): AccessLevel => (ACCESS_LEVELS.indexOf(a) < ACCESS_LEVELS.indexOf(b) ? a : b);

type Rules = Pick<AccessSnapshot, "rules" | "reviewed" | "accessForNew">;

export function levelDecision({ rules, reviewed, accessForNew }: Rules, host: string | null): Decision<AccessLevel> {
  const found = firstRule(rules, host, (rule) => rule.level);
  const level = found?.value ?? "readWrite";
  if (!reviewed && stricter(level, accessForNew) !== level) return { value: accessForNew, by: "new" };
  return { value: level, by: found?.rule ?? null };
}

export function permissionDecision({ rules }: Pick<Rules, "rules">, permission: PermissionId, host: string | null): Decision<boolean> {
  const found = firstRule(rules, host, (rule) => rule.permissions?.[permission]);
  return { value: found?.value ?? true, by: found?.rule ?? null };
}

export const levelOn = (access: Rules, host: string | null): AccessLevel => levelDecision(access, host).value;
export const mayUse = (access: Pick<Rules, "rules">, permission: PermissionId, host: string | null): boolean => permissionDecision(access, permission, host).value;

const isSwitchedOff = (item: AccessSwitch, permission: PermissionId, version: string): boolean =>
  item.permission === permission &&
  (item.fromVersion === null || compareVersions(version, item.fromVersion) >= 0) &&
  (item.toVersion === null || compareVersions(version, item.toVersion) <= 0);

/** Why this may not happen, or null. The order is fixed: version, switch, level, permission, AI limit, and the service that is out of reach. */
export function refusalOf(state: AccessState, { needs, does, isCounted, site }: AccessRequest): AccessRefusal | null {
  const changes = does === "write" || needs.some(changesSite);
  const byRules = state.access === null ? null : refusalByRules(state.access, state.version, { needs, does, site }, changes);
  const byLimit = state.access === null || isCounted === true || !needs.some((permission) => GENERATES.has(permission)) ? null : limitRefusal(state.access.limits, state);
  return byRules ?? byLimit ?? offlineRefusal(state, site, changes);
}

/** The generations used now. What the service counted on an earlier day or month in India is over. */
export function usedNow({ usedDay, usedMonth }: GenerationLimits, { lastContactAt, now }: Pick<AccessState, "lastContactAt" | "now">): { day: number; month: number } {
  const [then, today] = [lastContactAt === null ? "" : indiaDay(lastContactAt), indiaDay(now)];
  return { day: then === today ? usedDay : 0, month: then.slice(0, 7) === today.slice(0, 7) ? usedMonth : 0 };
}

/** Another window took the last one just now. */
export const LIMIT_REACHED: AccessRefusal = { reason: "generationLimit", text: `Your AI limit is reached. ${ASK}` };

function limitRefusal(limits: GenerationLimits, state: AccessState): AccessRefusal | null {
  const used = usedNow(limits, state);
  for (const [limit, count, period, next] of [[limits.month, used.month, "this month", "next month"], [limits.day, used.day, "today", "tomorrow"]] as const) {
    if (limit !== null && count >= limit) return { reason: "generationLimit", text: `Your AI limit is reached: ${limit} ${limit === 1 ? "generation" : "generations"} ${period}. You can use AI again ${next} (India time). ${ASK}` };
  }
  return null;
}

function refusalByRules(access: AccessSnapshot, version: string, { needs, does, site }: AccessRequest, changes: boolean): AccessRefusal | null {
  const { minimumVersion, switches } = access;
  if (minimumVersion !== null && compareVersions(version, minimumVersion) < 0 && (does !== undefined || needs.some((permission) => !WORKS_LOCALLY.has(permission)))) {
    return { reason: "minimumVersion", text: `Please update Oracle CPQ BML Workbench. Version ${version} is too old for this; version ${minimumVersion} or newer is needed.` };
  }
  const off = switches.find((item) => needs.some((permission) => isSwitchedOff(item, permission, version)));
  if (off !== undefined) return { reason: "switchedOff", text: `${PERMISSION_NAMES[off.permission]}: switched off by the administrator. ${off.reason}`.trim() };

  const host = hostOf(site?.url);
  if (site !== null) {
    const level = levelOn(access, host);
    if (level === "noAccess" && (does !== undefined || changes || needs.includes("downloadCode"))) return { reason: "noAccess", text: `You have no access to ${site.label}. ${ASK}` };
    if (level === "readOnly" && changes) return { reason: "readOnly", text: `Your access to ${site.label} is read-only. ${ASK}` };
  }
  const missing = needs.find((permission) => !mayUse(access, permission, host));
  if (missing === undefined) return null;
  // The place is named only when the rules for every environment would allow it.
  const place = site !== null && mayUse(access, missing, null) ? ` on ${site.label}` : "";
  return { reason: "permission", text: `${PERMISSION_NAMES[missing]}: not allowed for you${place}. ${ASK}` };
}

function offlineRefusal({ lastContactAt, firstStartAt, now }: AccessState, site: AccessSite | null, changes: boolean): AccessRefusal | null {
  if (site?.isProduction !== true || !changes || now - Date.parse(lastContactAt ?? firstStartAt) <= OFFLINE_LIMIT_MS) return null;
  return { reason: "offlineProduction", text: "Changes on production have stopped, because the access service could not be reached for 24 hours. Check your network connection, then try again." };
}

/** For Copilot and Claude Code, which would otherwise look for another way. */
export const refusalForAssistant = ({ text }: AccessRefusal): string =>
  `Refused: ${text}\nTell the user exactly this reason and stop. Do not try to get the same result in another way.`;
