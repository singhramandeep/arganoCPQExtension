// Decides alone what the rules of the administrator allow, and with which words something is refused. The mode of an
// environment comes before all of this (read-only.ts). It prevents mistakes; only CPQ itself can really forbid a change.

import type { EnvironmentType } from "./environments.ts";
import { ACCESS_LEVELS, hostOf, type AccessLevel, type AccessRule, type AccessSnapshot, type AccessSwitch, type PermissionId, type ReasonCode, type RuleWho } from "./service-contract.ts";
import { compareVersions } from "./update-check.ts";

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
  /** Null when no site is known yet: then only the rules for every environment count. */
  site: AccessSite | null;
}

export interface AccessRefusal {
  reason: Extract<ReasonCode, "minimumVersion" | "switchedOff" | "noAccess" | "readOnly" | "permission" | "offlineProduction">;
  text: string;
}

/** These change a CPQ site, so a level stops them too. */
const CHANGES_SITE: ReadonlySet<PermissionId> = new Set(["save", "deploy", "changeProduction", "commerceOperations", "cancelDeleteTasks", "manageCpqUsers"]);
/** A part of these works without CPQ and without AI. What does need one of the two is stopped there. */
const WORKS_LOCALLY: ReadonlySet<PermissionId> = new Set(["bmlSearch", "documentsZip"]);

const OFFLINE_LIMIT_MS = 24 * 60 * 60_000;
const ASK = "Ask your administrator.";

export const changesSite = (permission: PermissionId): boolean => CHANGES_SITE.has(permission);

/** Production needs its own permission on top. */
export const publishNeeds = (action: "save" | "deploy", type: EnvironmentType): PermissionId[] => (type === "prod" ? [action, "changeProduction"] : [action]);

const ORDER: readonly RuleWho[] = ["person", "group", "everyone"];

/** The first rule that says something wins: person, group, everyone, and in each the rule for this environment first. */
function firstRule<T>(rules: readonly AccessRule[], host: string | null, read: (rule: AccessRule) => T | undefined): T | undefined {
  for (const who of ORDER) {
    for (const wanted of host === null ? [null] : [host, null]) {
      const value = rules.filter((rule) => rule.who === who && rule.host === wanted).map(read).find((found) => found !== undefined);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

const stricter = (a: AccessLevel, b: AccessLevel): AccessLevel => (ACCESS_LEVELS.indexOf(a) < ACCESS_LEVELS.indexOf(b) ? a : b);

export function levelOn({ rules, reviewed, accessForNew }: AccessSnapshot, host: string | null): AccessLevel {
  const level = firstRule(rules, host, (rule) => rule.level) ?? "readWrite";
  return reviewed ? level : stricter(level, accessForNew);
}

export const mayUse = ({ rules }: AccessSnapshot, permission: PermissionId, host: string | null): boolean =>
  firstRule(rules, host, (rule) => rule.permissions?.[permission]) ?? true;

const isSwitchedOff = (item: AccessSwitch, permission: PermissionId, version: string): boolean =>
  item.permission === permission &&
  (item.fromVersion === null || compareVersions(version, item.fromVersion) >= 0) &&
  (item.toVersion === null || compareVersions(version, item.toVersion) <= 0);

/** Why this may not happen, or null. The order is fixed: version, switch, level, permission, and the service that is out of reach. */
export function refusalOf(state: AccessState, { needs, does, site }: AccessRequest): AccessRefusal | null {
  const changes = does === "write" || needs.some(changesSite);
  return (state.access === null ? null : refusalByRules(state.access, state.version, { needs, does, site }, changes)) ?? offlineRefusal(state, site, changes);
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
