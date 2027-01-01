// Types and strict checks for every ext_ function of the access service.
// Pure: no vscode, no network, no disk. Unknown fields are always refused.
// Ticket 05 will move EVENT field lists into activity.ts; until then they live here.

import { SCRIPT_TYPES, typeLabel } from "./script-types.ts";

export const CONTRACT_VERSION = 1 as const;

/** 12 permissions from the access-control spec. */
export const PERMISSIONS = [
  "save",
  "deploy",
  "changeProduction",
  "commerceOperations",
  "cancelDeleteTasks",
  "manageCpqUsers",
  "aiExtension",
  "aiTools",
  "aiWritesBml",
  "downloadCode",
  "bmlSearch",
  "documentsZip",
] as const;

export type PermissionId = (typeof PERMISSIONS)[number];

export const ACCESS_LEVELS = ["noAccess", "readOnly", "readWrite"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const RULE_WHO = ["person", "group", "everyone"] as const;
export type RuleWho = (typeof RULE_WHO)[number];

export const ACTION_RESULTS = ["done", "failed", "cancelled", "refused"] as const;
export type ActionResult = (typeof ACTION_RESULTS)[number];

export const MESSAGE_KINDS = ["info", "important"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const EDITORS = ["vscode", "cursor", "antigravity", "other"] as const;
export type EditorId = (typeof EDITORS)[number];

/** Why an action was refused or failed. Codes only: an error text can quote customer data. */
export const REASON_CODES = [
  "environmentReadOnly", "minimumVersion", "switchedOff", "noAccess", "readOnly", "permission", "generationLimit", "offlineProduction",
  "notAllowedByExtension", "conflict", "validationFailed", "signInFailed", "cpqRefused", "timeout", "noConnection", "notFound", "other",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** What the service or the check before sending says about one event that it does not take. */
export const EVENT_PROBLEMS = ["invalid", "tooOld", "tooMany"] as const;
export type EventProblem = (typeof EVENT_PROBLEMS)[number];

/** Every script type that may be sent. A type that this version does not know is sent as "Unknown". */
export const EVENT_SCRIPT_TYPES: readonly string[] = ["Util Library", "Commerce Library", "Unknown", ...new Set(SCRIPT_TYPES.map(typeLabel))];

export type ContractResult<T> = { ok: true; value: T } | { ok: false; problem: string };

const MAX_SHORT = 100;
const MAX_NAME = 200;
const MAX_EMAIL = 254;
const MAX_REASON = 200;
const MAX_TEXT = 2_000;
const MAX_EVENTS = 500;
/** 100 for everyone, a group and a person; the database keeps the same limits (0005). */
const MAX_RULES = 300;
const MAX_MESSAGES = 50;
const MAX_SWITCHES = 50;
const KEY_LENGTH = 64;
const ID_LENGTH = 36;
const MAX_HOST = 253;
const MAX_COMPUTERS = 50;
const MAX_DAYS = 800;
/** More lines than anyone changes in one hour of one script: a mistake of ours, not work. */
const MAX_LINES = 1_000_000;
const MAX_DURATION_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fail = (problem: string): { ok: false; problem: string } => ({ ok: false, problem });

function onlyKeys(raw: Record<string, unknown>, allowed: readonly string[], path: string): ContractResult<void> {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) return fail(`${path}: unknown field '${key}'`);
  }
  return { ok: true, value: undefined };
}

function asString(raw: unknown, path: string, max: number, { allowEmpty = false } = {}): ContractResult<string> {
  if (typeof raw !== "string") return fail(`${path}: must be a string`);
  if (!allowEmpty && raw.trim() === "") return fail(`${path}: must not be empty`);
  if (raw.length > max) return fail(`${path}: too long`);
  return { ok: true, value: raw };
}

function asInt(raw: unknown, path: string, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): ContractResult<number> {
  if (typeof raw !== "number" || !Number.isInteger(raw)) return fail(`${path}: must be an integer`);
  if (raw < min || raw > max) return fail(`${path}: out of range`);
  return { ok: true, value: raw };
}

function asBool(raw: unknown, path: string): ContractResult<boolean> {
  if (typeof raw !== "boolean") return fail(`${path}: must be a boolean`);
  return { ok: true, value: raw };
}

function asEnum<T extends string>(raw: unknown, values: readonly T[], path: string): ContractResult<T> {
  if (typeof raw !== "string" || !(values as readonly string[]).includes(raw)) return fail(`${path}: unknown value`);
  return { ok: true, value: raw as T };
}

function asNullableString(raw: unknown, path: string, max: number): ContractResult<string | null> {
  if (raw === null) return { ok: true, value: null };
  return asString(raw, path, max, { allowEmpty: true });
}

/** Host of a CPQ address: small letters only, no scheme, port or path. */
export function parseHost(raw: unknown, path = "host"): ContractResult<string> {
  const text = asString(raw, path, MAX_HOST);
  if (!text.ok) return text;
  if (text.value !== text.value.toLowerCase()) return fail(`${path}: must be lower case`);
  if (/[/:?#\s]/.test(text.value) || text.value.includes("\\")) return fail(`${path}: must be a host name only`);
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(text.value) && text.value !== "localhost") {
    return fail(`${path}: invalid host`);
  }
  return text;
}

/** The host that the rules and the events use for an address of a CPQ site; null when it is not a usable one. */
export function hostOf(url: string | undefined): string | null {
  if (url === undefined || !URL.canParse(url)) return null;
  const host = parseHost(new URL(url).hostname);
  return host.ok ? host.value : null;
}

function parseComputerKey(raw: unknown, path = "computerKey"): ContractResult<string> {
  const text = asString(raw, path, KEY_LENGTH);
  if (!text.ok) return text;
  if (text.value.length !== KEY_LENGTH || !/^[a-f0-9]+$/i.test(text.value)) return fail(`${path}: must be 64 hex characters`);
  return text;
}

function parseId(raw: unknown, path: string): ContractResult<string> {
  const text = asString(raw, path, ID_LENGTH);
  if (!text.ok) return text;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text.value)) {
    return fail(`${path}: must be a UUID`);
  }
  return text;
}

function parseIsoTime(raw: unknown, path: string): ContractResult<string> {
  const text = asString(raw, path, 40);
  if (!text.ok) return text;
  const ms = Date.parse(text.value);
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== text.value) return fail(`${path}: must be an ISO time in UTC`);
  return text;
}

/** A time at the start of an hour or a minute. */
function parseStartOf(raw: unknown, path: string, unitMs: number): ContractResult<string> {
  const time = parseIsoTime(raw, path);
  if (!time.ok) return time;
  if (Date.parse(time.value) % unitMs !== 0) return fail(`${path}: must be the start of the hour or minute`);
  return time;
}

/** The name that CPQ gives. A rule name may have a slash in it, so only what is certainly a file path is refused. */
function parseScriptName(raw: unknown, path: string): ContractResult<string> {
  const text = asString(raw, path, MAX_NAME);
  if (!text.ok) return text;
  if (/^\s*([a-z]:|[\\/])/i.test(text.value) || /\.bml\s*$/i.test(text.value)) return fail(`${path}: must not be a file path`);
  return text;
}

/** The ID of a command, tool or model. Without spaces, so that a prompt or an error text never fits. */
function parseIdentifier(raw: unknown, path: string): ContractResult<string> {
  const text = asString(raw, path, MAX_SHORT);
  if (!text.ok) return text;
  if (!/^[a-z0-9][a-z0-9._:/@-]*$/i.test(text.value)) return fail(`${path}: must be an identifier`);
  return text;
}

function parseReason(raw: unknown, path: string): ContractResult<ReasonCode | null> {
  return raw === null ? { ok: true, value: null } : asEnum(raw, REASON_CODES, path);
}

function parseScriptType(raw: unknown, path: string): ContractResult<string | null> {
  return raw === null ? { ok: true, value: null } : asEnum(raw, EVENT_SCRIPT_TYPES, path);
}

function parsePermissionMap(raw: unknown, path: string): ContractResult<Partial<Record<PermissionId, boolean>>> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, PERMISSIONS, path);
  if (!keys.ok) return keys;
  const out: Partial<Record<PermissionId, boolean>> = {};
  for (const id of PERMISSIONS) {
    if (!(id in raw)) continue;
    const flag = asBool(raw[id], `${path}.${id}`);
    if (!flag.ok) return flag;
    out[id] = flag.value;
  }
  return { ok: true, value: out };
}

export interface AccessRule {
  who: RuleWho;
  host: string | null;
  level?: AccessLevel;
  permissions?: Partial<Record<PermissionId, boolean>>;
}

export interface AccessSwitch {
  permission: PermissionId;
  fromVersion: string | null;
  toVersion: string | null;
  reason: string;
}

export interface AccessMessage {
  id: string;
  kind: MessageKind;
  title: string;
  text: string;
  link: string | null;
  endsAt: string | null;
  /** Seen by this person, also on another computer. */
  seen: boolean;
}

export interface GenerationLimits {
  day: number | null;
  month: number | null;
  usedDay: number;
  usedMonth: number;
}

export interface AccessSnapshot {
  /** Changes with everything below except `lastContactAt`. */
  revision: string;
  reviewed: boolean;
  differentKey: boolean;
  accessForNew: AccessLevel;
  rules: readonly AccessRule[];
  switches: readonly AccessSwitch[];
  minimumVersion: string | null;
  messages: readonly AccessMessage[];
  limits: GenerationLimits;
  lastContactAt: string;
}

export interface ActionEvent {
  id: string;
  type: "action";
  at: string;
  action: string;
  host: string | null;
  customer: string | null;
  environment: string | null;
  scriptName: string | null;
  scriptType: string | null;
  durationMs: number | null;
  result: ActionResult;
  reason: ReasonCode | null;
  version: string;
  editor: EditorId;
}

export interface LinesEvent {
  id: string;
  type: "lines";
  at: string;
  hour: string;
  scriptName: string;
  scriptType: string | null;
  host: string | null;
  customer: string | null;
  environment: string | null;
  typedAdded: number;
  typedDeleted: number;
  aiAdded: number;
  aiDeleted: number;
  largeInsertAdded: number;
  largeInsertDeleted: number;
  downloadedAdded: number;
  downloadedDeleted: number;
  created: boolean;
  edited: boolean;
  deleted: boolean;
  version: string;
  editor: EditorId;
}

export interface AiEvent {
  id: string;
  type: "ai";
  at: string;
  tool: string;
  model: string | null;
  generations: number;
  lines: number;
  version: string;
  editor: EditorId;
}

export interface ActiveEvent {
  id: string;
  type: "active";
  at: string;
  minute: string;
  version: string;
  editor: EditorId;
}

export type ActivityEvent = ActionEvent | LinesEvent | AiEvent | ActiveEvent;

export interface RegisterRequest {
  contract: typeof CONTRACT_VERSION;
  machineName: string;
  windowsUser: string;
  name: string;
  email: string;
  computerKey: string;
  editor: EditorId;
  extensionVersion: string;
  osVersion: string;
}

export interface RegisterResponse {
  contract: typeof CONTRACT_VERSION;
  access: AccessSnapshot;
}

export interface RefusedEvent {
  id: string;
  problem: EventProblem;
}

export interface SyncRequest {
  contract: typeof CONTRACT_VERSION;
  computerKey: string;
  /** Sent each time, because a computer can be renamed. */
  machineName: string;
  windowsUser: string;
  name: string;
  email: string;
  editor: EditorId;
  extensionVersion: string;
  osVersion: string;
  droppedEvents: number;
  /** `revision` of the last access that arrived, or null. The answer has the access only when it is another one. */
  knownRevision: string | null;
  /** IDs of messages that the user has seen since the last answer. */
  seenMessages: readonly string[];
  events: readonly ActivityEvent[];
}

export interface SyncResponse {
  contract: typeof CONTRACT_VERSION;
  changed: boolean;
  access: AccessSnapshot | null;
  /** Events that were not stored and must not be sent again. All others were stored. */
  refusedEvents: readonly RefusedEvent[];
}

export interface CheckWriteRequest {
  contract: typeof CONTRACT_VERSION;
  computerKey: string;
}

/** The access of this moment. `access.ts` decides from it, so that the service never gives a second opinion. */
export interface CheckWriteResponse {
  contract: typeof CONTRACT_VERSION;
  access: AccessSnapshot;
}

export interface TakeGenerationRequest {
  contract: typeof CONTRACT_VERSION;
  computerKey: string;
  generationId: string;
  /** The work was done while the service could not be reached: count it, also above the limit. */
  alreadyDone: boolean;
}

export interface TakeGenerationResponse {
  contract: typeof CONTRACT_VERSION;
  /** False only when a limit is reached. */
  taken: boolean;
  limits: GenerationLimits;
}

export interface ReturnGenerationRequest {
  contract: typeof CONTRACT_VERSION;
  computerKey: string;
  generationId: string;
}

export interface ReturnGenerationResponse {
  contract: typeof CONTRACT_VERSION;
  returned: boolean;
  limits: GenerationLimits;
}

export interface MyActivityRequest {
  contract: typeof CONTRACT_VERSION;
  computerKey: string;
  from: string;
  to: string;
}

export interface OwnComputer {
  machineName: string;
  editor: EditorId;
  extensionVersion: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

const DAY_COUNTS = [
  "activeMinutes", "actions", "failed", "refused", "typedLines", "aiLines", "largeInsertLines", "deletedLines", "created", "edited", "deleted", "generations",
] as const;
/** What a person did on one day (UTC). The lines are added lines, and estimates. */
export type DayTotal = { day: string } & Record<(typeof DAY_COUNTS)[number], number>;

export interface MyActivityResponse {
  contract: typeof CONTRACT_VERSION;
  /** True while "Different key" is open. Then there are no computers and no events. */
  blocked: boolean;
  computers: readonly OwnComputer[];
  days: readonly DayTotal[];
  /** The newest ones of the last 90 days; active minutes are only in `days`. */
  events: readonly ActivityEvent[];
}

const FORBIDDEN_REQUEST_FIELDS = ["ip", "ipAddress", "personId", "person", "userId"] as const;

function rejectForbidden(raw: Record<string, unknown>, path: string): ContractResult<void> {
  for (const key of Object.keys(raw)) {
    if ((FORBIDDEN_REQUEST_FIELDS as readonly string[]).includes(key)) return fail(`${path}: unknown field '${key}'`);
  }
  return { ok: true, value: undefined };
}

function parseContract(raw: unknown, path: string): ContractResult<typeof CONTRACT_VERSION> {
  if (raw !== CONTRACT_VERSION) return fail(`${path}: unsupported contract`);
  return { ok: true, value: CONTRACT_VERSION };
}

function parseRule(raw: unknown, path: string): ContractResult<AccessRule> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["who", "host", "level", "permissions"], path);
  if (!keys.ok) return keys;
  const who = asEnum(raw.who, RULE_WHO, `${path}.who`);
  if (!who.ok) return who;
  let host: string | null = null;
  if (raw.host !== null && raw.host !== undefined) {
    const parsed = parseHost(raw.host, `${path}.host`);
    if (!parsed.ok) return parsed;
    host = parsed.value;
  } else if (raw.host === undefined) {
    return fail(`${path}.host: must be a string or null`);
  }
  const rule: AccessRule = { who: who.value, host };
  if ("level" in raw) {
    const level = asEnum(raw.level, ACCESS_LEVELS, `${path}.level`);
    if (!level.ok) return level;
    rule.level = level.value;
  }
  if ("permissions" in raw) {
    const permissions = parsePermissionMap(raw.permissions, `${path}.permissions`);
    if (!permissions.ok) return permissions;
    rule.permissions = permissions.value;
  }
  if (rule.level === undefined && Object.keys(rule.permissions ?? {}).length === 0) return fail(`${path}: must have a level or a permission`);
  return { ok: true, value: rule };
}

function parseSwitch(raw: unknown, path: string): ContractResult<AccessSwitch> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["permission", "fromVersion", "toVersion", "reason"], path);
  if (!keys.ok) return keys;
  const permission = asEnum(raw.permission, PERMISSIONS, `${path}.permission`);
  if (!permission.ok) return permission;
  const fromVersion = asNullableString(raw.fromVersion, `${path}.fromVersion`, MAX_SHORT);
  if (!fromVersion.ok) return fromVersion;
  const toVersion = asNullableString(raw.toVersion, `${path}.toVersion`, MAX_SHORT);
  if (!toVersion.ok) return toVersion;
  const reason = asString(raw.reason, `${path}.reason`, MAX_REASON);
  if (!reason.ok) return reason;
  return { ok: true, value: { permission: permission.value, fromVersion: fromVersion.value, toVersion: toVersion.value, reason: reason.value } };
}

function parseMessage(raw: unknown, path: string): ContractResult<AccessMessage> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["id", "kind", "title", "text", "link", "endsAt", "seen"], path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const kind = asEnum(raw.kind, MESSAGE_KINDS, `${path}.kind`);
  if (!kind.ok) return kind;
  const title = asString(raw.title, `${path}.title`, MAX_SHORT);
  if (!title.ok) return title;
  const text = asString(raw.text, `${path}.text`, MAX_TEXT);
  if (!text.ok) return text;
  let link: string | null = null;
  if (raw.link !== null && raw.link !== undefined) {
    const parsed = asString(raw.link, `${path}.link`, MAX_TEXT);
    if (!parsed.ok) return parsed;
    if (!parsed.value.startsWith("https://")) return fail(`${path}.link: must be https`);
    link = parsed.value;
  } else if (raw.link === undefined) {
    return fail(`${path}.link: must be a string or null`);
  }
  let endsAt: string | null = null;
  if (raw.endsAt !== null && raw.endsAt !== undefined) {
    const parsed = parseIsoTime(raw.endsAt, `${path}.endsAt`);
    if (!parsed.ok) return parsed;
    endsAt = parsed.value;
  } else if (raw.endsAt === undefined) {
    return fail(`${path}.endsAt: must be a string or null`);
  }
  const seen = asBool(raw.seen, `${path}.seen`);
  if (!seen.ok) return seen;
  return { ok: true, value: { id: id.value, kind: kind.value, title: title.value, text: text.value, link, endsAt, seen: seen.value } };
}

function parseLimits(raw: unknown, path: string): ContractResult<GenerationLimits> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["day", "month", "usedDay", "usedMonth"], path);
  if (!keys.ok) return keys;
  const day = raw.day === null ? { ok: true as const, value: null } : asInt(raw.day, `${path}.day`, { min: 0 });
  if (!day.ok) return day;
  const month = raw.month === null ? { ok: true as const, value: null } : asInt(raw.month, `${path}.month`, { min: 0 });
  if (!month.ok) return month;
  const usedDay = asInt(raw.usedDay, `${path}.usedDay`, { min: 0 });
  if (!usedDay.ok) return usedDay;
  const usedMonth = asInt(raw.usedMonth, `${path}.usedMonth`, { min: 0 });
  if (!usedMonth.ok) return usedMonth;
  return { ok: true, value: { day: day.value, month: month.value, usedDay: usedDay.value, usedMonth: usedMonth.value } };
}

function parseList<T>(raw: unknown, path: string, max: number, item: (value: unknown, path: string) => ContractResult<T>): ContractResult<T[]> {
  if (!Array.isArray(raw)) return fail(`${path}: must be an array`);
  if (raw.length > max) return fail(`${path}: too long`);
  const out: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    const parsed = item(raw[i], `${path}[${i}]`);
    if (!parsed.ok) return parsed;
    out.push(parsed.value);
  }
  return { ok: true, value: out };
}

export function parseAccessSnapshot(raw: unknown, path = "access"): ContractResult<AccessSnapshot> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(
    raw,
    ["revision", "reviewed", "differentKey", "accessForNew", "rules", "switches", "minimumVersion", "messages", "limits", "lastContactAt"],
    path,
  );
  if (!keys.ok) return keys;
  const reviewed = asBool(raw.reviewed, `${path}.reviewed`);
  if (!reviewed.ok) return reviewed;
  const differentKey = asBool(raw.differentKey, `${path}.differentKey`);
  if (!differentKey.ok) return differentKey;
  const revision = parseIdentifier(raw.revision, `${path}.revision`);
  if (!revision.ok) return revision;
  const accessForNew = asEnum(raw.accessForNew, ACCESS_LEVELS, `${path}.accessForNew`);
  if (!accessForNew.ok) return accessForNew;
  const rules = parseList(raw.rules, `${path}.rules`, MAX_RULES, parseRule);
  if (!rules.ok) return rules;
  const switches = parseList(raw.switches, `${path}.switches`, MAX_SWITCHES, parseSwitch);
  if (!switches.ok) return switches;
  const minimumVersion = asNullableString(raw.minimumVersion, `${path}.minimumVersion`, MAX_SHORT);
  if (!minimumVersion.ok) return minimumVersion;
  const messages = parseList(raw.messages, `${path}.messages`, MAX_MESSAGES, parseMessage);
  if (!messages.ok) return messages;
  const limits = parseLimits(raw.limits, `${path}.limits`);
  if (!limits.ok) return limits;
  const lastContactAt = parseIsoTime(raw.lastContactAt, `${path}.lastContactAt`);
  if (!lastContactAt.ok) return lastContactAt;
  return {
    ok: true,
    value: {
      reviewed: reviewed.value,
      differentKey: differentKey.value,
      revision: revision.value,
      accessForNew: accessForNew.value,
      rules: rules.value,
      switches: switches.value,
      minimumVersion: minimumVersion.value,
      messages: messages.value,
      limits: limits.value,
      lastContactAt: lastContactAt.value,
    },
  };
}

const ACTION_KEYS = [
  "id", "type", "at", "action", "host", "customer", "environment", "scriptName", "scriptType",
  "durationMs", "result", "reason", "version", "editor",
] as const;
const LINES_KEYS = [
  "id", "type", "at", "hour", "scriptName", "scriptType", "host", "customer", "environment",
  "typedAdded", "typedDeleted", "aiAdded", "aiDeleted", "largeInsertAdded", "largeInsertDeleted",
  "downloadedAdded", "downloadedDeleted", "created", "edited", "deleted", "version", "editor",
] as const;
const AI_KEYS = ["id", "type", "at", "tool", "model", "generations", "lines", "version", "editor"] as const;
const ACTIVE_KEYS = ["id", "type", "at", "minute", "version", "editor"] as const;

function parseNullableHost(raw: unknown, path: string): ContractResult<string | null> {
  if (raw === null) return { ok: true, value: null };
  return parseHost(raw, path);
}

function parseNullableScript(raw: unknown, path: string): ContractResult<string | null> {
  if (raw === null) return { ok: true, value: null };
  return parseScriptName(raw, path);
}

function parseActionEvent(raw: Record<string, unknown>, path: string): ContractResult<ActionEvent> {
  const keys = onlyKeys(raw, ACTION_KEYS, path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const at = parseIsoTime(raw.at, `${path}.at`);
  if (!at.ok) return at;
  const action = parseIdentifier(raw.action, `${path}.action`);
  if (!action.ok) return action;
  const host = parseNullableHost(raw.host, `${path}.host`);
  if (!host.ok) return host;
  const customer = asNullableString(raw.customer, `${path}.customer`, MAX_NAME);
  if (!customer.ok) return customer;
  const environment = asNullableString(raw.environment, `${path}.environment`, MAX_NAME);
  if (!environment.ok) return environment;
  const scriptName = parseNullableScript(raw.scriptName, `${path}.scriptName`);
  if (!scriptName.ok) return scriptName;
  const scriptType = parseScriptType(raw.scriptType, `${path}.scriptType`);
  if (!scriptType.ok) return scriptType;
  const durationMs = raw.durationMs === null ? { ok: true as const, value: null } : asInt(raw.durationMs, `${path}.durationMs`, { max: MAX_DURATION_MS });
  if (!durationMs.ok) return durationMs;
  const result = asEnum(raw.result, ACTION_RESULTS, `${path}.result`);
  if (!result.ok) return result;
  const reason = parseReason(raw.reason, `${path}.reason`);
  if (!reason.ok) return reason;
  const version = asString(raw.version, `${path}.version`, MAX_SHORT);
  if (!version.ok) return version;
  const editor = asEnum(raw.editor, EDITORS, `${path}.editor`);
  if (!editor.ok) return editor;
  return {
    ok: true,
    value: {
      id: id.value, type: "action", at: at.value, action: action.value, host: host.value, customer: customer.value,
      environment: environment.value, scriptName: scriptName.value, scriptType: scriptType.value, durationMs: durationMs.value,
      result: result.value, reason: reason.value, version: version.value, editor: editor.value,
    },
  };
}

function parseLineCounts(raw: Record<string, unknown>, path: string): ContractResult<Record<(typeof LINES_KEYS)[number], number>> {
  const counts: Record<string, number> = {};
  for (const field of [
    "typedAdded", "typedDeleted", "aiAdded", "aiDeleted", "largeInsertAdded", "largeInsertDeleted", "downloadedAdded", "downloadedDeleted",
  ] as const) {
    const n = asInt(raw[field], `${path}.${field}`, { max: MAX_LINES });
    if (!n.ok) return n;
    counts[field] = n.value;
  }
  return { ok: true, value: counts as Record<(typeof LINES_KEYS)[number], number> };
}

function parseLinesEvent(raw: Record<string, unknown>, path: string): ContractResult<LinesEvent> {
  const keys = onlyKeys(raw, LINES_KEYS, path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const at = parseIsoTime(raw.at, `${path}.at`);
  if (!at.ok) return at;
  const hour = parseStartOf(raw.hour, `${path}.hour`, HOUR_MS);
  if (!hour.ok) return hour;
  const scriptName = parseScriptName(raw.scriptName, `${path}.scriptName`);
  if (!scriptName.ok) return scriptName;
  const scriptType = parseScriptType(raw.scriptType, `${path}.scriptType`);
  if (!scriptType.ok) return scriptType;
  const host = parseNullableHost(raw.host, `${path}.host`);
  if (!host.ok) return host;
  const customer = asNullableString(raw.customer, `${path}.customer`, MAX_NAME);
  if (!customer.ok) return customer;
  const environment = asNullableString(raw.environment, `${path}.environment`, MAX_NAME);
  if (!environment.ok) return environment;
  const counts = parseLineCounts(raw, path);
  if (!counts.ok) return counts;
  const created = asBool(raw.created, `${path}.created`);
  if (!created.ok) return created;
  const edited = asBool(raw.edited, `${path}.edited`);
  if (!edited.ok) return edited;
  const deleted = asBool(raw.deleted, `${path}.deleted`);
  if (!deleted.ok) return deleted;
  const version = asString(raw.version, `${path}.version`, MAX_SHORT);
  if (!version.ok) return version;
  const editor = asEnum(raw.editor, EDITORS, `${path}.editor`);
  if (!editor.ok) return editor;
  return {
    ok: true,
    value: {
      id: id.value, type: "lines", at: at.value, hour: hour.value, scriptName: scriptName.value, scriptType: scriptType.value,
      host: host.value, customer: customer.value, environment: environment.value,
      typedAdded: counts.value.typedAdded, typedDeleted: counts.value.typedDeleted, aiAdded: counts.value.aiAdded, aiDeleted: counts.value.aiDeleted,
      largeInsertAdded: counts.value.largeInsertAdded, largeInsertDeleted: counts.value.largeInsertDeleted,
      downloadedAdded: counts.value.downloadedAdded, downloadedDeleted: counts.value.downloadedDeleted,
      created: created.value, edited: edited.value, deleted: deleted.value, version: version.value, editor: editor.value,
    },
  };
}

function parseAiEvent(raw: Record<string, unknown>, path: string): ContractResult<AiEvent> {
  const keys = onlyKeys(raw, AI_KEYS, path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const at = parseIsoTime(raw.at, `${path}.at`);
  if (!at.ok) return at;
  const tool = parseIdentifier(raw.tool, `${path}.tool`);
  if (!tool.ok) return tool;
  const model = raw.model === null ? { ok: true as const, value: null } : parseIdentifier(raw.model, `${path}.model`);
  if (!model.ok) return model;
  const generations = asInt(raw.generations, `${path}.generations`, { min: 0 });
  if (!generations.ok) return generations;
  const lines = asInt(raw.lines, `${path}.lines`, { max: MAX_LINES });
  if (!lines.ok) return lines;
  const version = asString(raw.version, `${path}.version`, MAX_SHORT);
  if (!version.ok) return version;
  const editor = asEnum(raw.editor, EDITORS, `${path}.editor`);
  if (!editor.ok) return editor;
  return {
    ok: true,
    value: {
      id: id.value, type: "ai", at: at.value, tool: tool.value, model: model.value,
      generations: generations.value, lines: lines.value, version: version.value, editor: editor.value,
    },
  };
}

function parseActiveEvent(raw: Record<string, unknown>, path: string): ContractResult<ActiveEvent> {
  const keys = onlyKeys(raw, ACTIVE_KEYS, path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const at = parseIsoTime(raw.at, `${path}.at`);
  if (!at.ok) return at;
  const minute = parseStartOf(raw.minute, `${path}.minute`, MINUTE_MS);
  if (!minute.ok) return minute;
  const version = asString(raw.version, `${path}.version`, MAX_SHORT);
  if (!version.ok) return version;
  const editor = asEnum(raw.editor, EDITORS, `${path}.editor`);
  if (!editor.ok) return editor;
  return { ok: true, value: { id: id.value, type: "active", at: at.value, minute: minute.value, version: version.value, editor: editor.value } };
}

export function parseActivityEvent(raw: unknown, path = "event"): ContractResult<ActivityEvent> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  if (raw.type === "action") return parseActionEvent(raw, path);
  if (raw.type === "lines") return parseLinesEvent(raw, path);
  if (raw.type === "ai") return parseAiEvent(raw, path);
  if (raw.type === "active") return parseActiveEvent(raw, path);
  return fail(`${path}.type: unknown value`);
}

function parseEventList(raw: unknown, path: string): ContractResult<ActivityEvent[]> {
  return parseList(raw, path, MAX_EVENTS, parseActivityEvent);
}

export function parseRegisterRequest(raw: unknown): ContractResult<RegisterRequest> {
  if (!isRecord(raw)) return fail("register: must be an object");
  const forbidden = rejectForbidden(raw, "register");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(
    raw,
    ["contract", "machineName", "windowsUser", "name", "email", "computerKey", "editor", "extensionVersion", "osVersion"],
    "register",
  );
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "register.contract");
  if (!contract.ok) return contract;
  const machineName = asString(raw.machineName, "register.machineName", MAX_SHORT);
  if (!machineName.ok) return machineName;
  const windowsUser = asString(raw.windowsUser, "register.windowsUser", MAX_SHORT);
  if (!windowsUser.ok) return windowsUser;
  const name = asString(raw.name, "register.name", MAX_NAME, { allowEmpty: true });
  if (!name.ok) return name;
  const email = asString(raw.email, "register.email", MAX_EMAIL, { allowEmpty: true });
  if (!email.ok) return email;
  const computerKey = parseComputerKey(raw.computerKey, "register.computerKey");
  if (!computerKey.ok) return computerKey;
  const editor = asEnum(raw.editor, EDITORS, "register.editor");
  if (!editor.ok) return editor;
  const extensionVersion = asString(raw.extensionVersion, "register.extensionVersion", MAX_SHORT);
  if (!extensionVersion.ok) return extensionVersion;
  const osVersion = asString(raw.osVersion, "register.osVersion", MAX_SHORT);
  if (!osVersion.ok) return osVersion;
  return {
    ok: true,
    value: {
      contract: contract.value,
      machineName: machineName.value,
      windowsUser: windowsUser.value,
      name: name.value,
      email: email.value,
      computerKey: computerKey.value,
      editor: editor.value,
      extensionVersion: extensionVersion.value,
      osVersion: osVersion.value,
    },
  };
}

export function parseRegisterResponse(raw: unknown): ContractResult<RegisterResponse> {
  if (!isRecord(raw)) return fail("registerResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "access"], "registerResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "registerResponse.contract");
  if (!contract.ok) return contract;
  const access = parseAccessSnapshot(raw.access, "registerResponse.access");
  if (!access.ok) return access;
  return { ok: true, value: { contract: contract.value, access: access.value } };
}

export function parseSyncRequest(raw: unknown): ContractResult<SyncRequest> {
  if (!isRecord(raw)) return fail("sync: must be an object");
  const forbidden = rejectForbidden(raw, "sync");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(
    raw,
    ["contract", "computerKey", "machineName", "windowsUser", "name", "email", "editor", "extensionVersion", "osVersion", "droppedEvents", "knownRevision", "seenMessages", "events"],
    "sync",
  );
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "sync.contract");
  if (!contract.ok) return contract;
  const computerKey = parseComputerKey(raw.computerKey, "sync.computerKey");
  if (!computerKey.ok) return computerKey;
  const machineName = asString(raw.machineName, "sync.machineName", MAX_SHORT);
  if (!machineName.ok) return machineName;
  const windowsUser = asString(raw.windowsUser, "sync.windowsUser", MAX_SHORT);
  if (!windowsUser.ok) return windowsUser;
  const name = asString(raw.name, "sync.name", MAX_NAME, { allowEmpty: true });
  if (!name.ok) return name;
  const email = asString(raw.email, "sync.email", MAX_EMAIL, { allowEmpty: true });
  if (!email.ok) return email;
  const editor = asEnum(raw.editor, EDITORS, "sync.editor");
  if (!editor.ok) return editor;
  const extensionVersion = asString(raw.extensionVersion, "sync.extensionVersion", MAX_SHORT);
  if (!extensionVersion.ok) return extensionVersion;
  const osVersion = asString(raw.osVersion, "sync.osVersion", MAX_SHORT);
  if (!osVersion.ok) return osVersion;
  const droppedEvents = asInt(raw.droppedEvents, "sync.droppedEvents", { min: 0 });
  if (!droppedEvents.ok) return droppedEvents;
  const knownRevision = raw.knownRevision === null ? { ok: true as const, value: null } : parseIdentifier(raw.knownRevision, "sync.knownRevision");
  if (!knownRevision.ok) return knownRevision;
  const seenMessages = parseList(raw.seenMessages, "sync.seenMessages", MAX_MESSAGES, parseId);
  if (!seenMessages.ok) return seenMessages;
  const events = parseEventList(raw.events, "sync.events");
  if (!events.ok) return events;
  return {
    ok: true,
    value: {
      contract: contract.value,
      computerKey: computerKey.value,
      machineName: machineName.value,
      windowsUser: windowsUser.value,
      name: name.value,
      email: email.value,
      editor: editor.value,
      extensionVersion: extensionVersion.value,
      osVersion: osVersion.value,
      droppedEvents: droppedEvents.value,
      knownRevision: knownRevision.value,
      seenMessages: seenMessages.value,
      events: events.value,
    },
  };
}

function parseRefusedEvent(raw: unknown, path: string): ContractResult<RefusedEvent> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["id", "problem"], path);
  if (!keys.ok) return keys;
  const id = parseId(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const problem = asEnum(raw.problem, EVENT_PROBLEMS, `${path}.problem`);
  if (!problem.ok) return problem;
  return { ok: true, value: { id: id.value, problem: problem.value } };
}

/** Checks each event alone, before sending, so that one bad event never holds back the others. */
export function splitEvents(raw: readonly unknown[]): { good: ActivityEvent[]; badCount: number } {
  const good = raw.map((event) => parseActivityEvent(event, "event")).filter((result) => result.ok).map((result) => result.value);
  return { good, badCount: raw.length - good.length };
}

export function parseSyncResponse(raw: unknown): ContractResult<SyncResponse> {
  if (!isRecord(raw)) return fail("syncResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "changed", "access", "refusedEvents"], "syncResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "syncResponse.contract");
  if (!contract.ok) return contract;
  const changed = asBool(raw.changed, "syncResponse.changed");
  if (!changed.ok) return changed;
  const refusedEvents = parseList(raw.refusedEvents, "syncResponse.refusedEvents", MAX_EVENTS, parseRefusedEvent);
  if (!refusedEvents.ok) return refusedEvents;
  if (changed.value !== (raw.access !== null)) return fail("syncResponse.access: must be there exactly when something changed");
  if (raw.access === null) return { ok: true, value: { contract: contract.value, changed: false, access: null, refusedEvents: refusedEvents.value } };
  const access = parseAccessSnapshot(raw.access, "syncResponse.access");
  if (!access.ok) return access;
  return { ok: true, value: { contract: contract.value, changed: true, access: access.value, refusedEvents: refusedEvents.value } };
}

export function parseCheckWriteRequest(raw: unknown): ContractResult<CheckWriteRequest> {
  if (!isRecord(raw)) return fail("checkWrite: must be an object");
  const forbidden = rejectForbidden(raw, "checkWrite");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(raw, ["contract", "computerKey"], "checkWrite");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "checkWrite.contract");
  if (!contract.ok) return contract;
  const computerKey = parseComputerKey(raw.computerKey, "checkWrite.computerKey");
  if (!computerKey.ok) return computerKey;
  return { ok: true, value: { contract: contract.value, computerKey: computerKey.value } };
}

export function parseCheckWriteResponse(raw: unknown): ContractResult<CheckWriteResponse> {
  if (!isRecord(raw)) return fail("checkWriteResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "access"], "checkWriteResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "checkWriteResponse.contract");
  if (!contract.ok) return contract;
  const access = parseAccessSnapshot(raw.access, "checkWriteResponse.access");
  if (!access.ok) return access;
  return { ok: true, value: { contract: contract.value, access: access.value } };
}

export function parseTakeGenerationRequest(raw: unknown): ContractResult<TakeGenerationRequest> {
  if (!isRecord(raw)) return fail("takeGeneration: must be an object");
  const forbidden = rejectForbidden(raw, "takeGeneration");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(raw, ["contract", "computerKey", "generationId", "alreadyDone"], "takeGeneration");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "takeGeneration.contract");
  if (!contract.ok) return contract;
  const computerKey = parseComputerKey(raw.computerKey, "takeGeneration.computerKey");
  if (!computerKey.ok) return computerKey;
  const generationId = parseId(raw.generationId, "takeGeneration.generationId");
  if (!generationId.ok) return generationId;
  const alreadyDone = asBool(raw.alreadyDone, "takeGeneration.alreadyDone");
  if (!alreadyDone.ok) return alreadyDone;
  return { ok: true, value: { contract: contract.value, computerKey: computerKey.value, generationId: generationId.value, alreadyDone: alreadyDone.value } };
}

export function parseTakeGenerationResponse(raw: unknown): ContractResult<TakeGenerationResponse> {
  if (!isRecord(raw)) return fail("takeGenerationResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "taken", "limits"], "takeGenerationResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "takeGenerationResponse.contract");
  if (!contract.ok) return contract;
  const taken = asBool(raw.taken, "takeGenerationResponse.taken");
  if (!taken.ok) return taken;
  const limits = parseLimits(raw.limits, "takeGenerationResponse.limits");
  if (!limits.ok) return limits;
  return { ok: true, value: { contract: contract.value, taken: taken.value, limits: limits.value } };
}

export function parseReturnGenerationRequest(raw: unknown): ContractResult<ReturnGenerationRequest> {
  if (!isRecord(raw)) return fail("returnGeneration: must be an object");
  const forbidden = rejectForbidden(raw, "returnGeneration");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(raw, ["contract", "computerKey", "generationId"], "returnGeneration");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "returnGeneration.contract");
  if (!contract.ok) return contract;
  const computerKey = parseComputerKey(raw.computerKey, "returnGeneration.computerKey");
  if (!computerKey.ok) return computerKey;
  const generationId = parseId(raw.generationId, "returnGeneration.generationId");
  if (!generationId.ok) return generationId;
  return { ok: true, value: { contract: contract.value, computerKey: computerKey.value, generationId: generationId.value } };
}

export function parseReturnGenerationResponse(raw: unknown): ContractResult<ReturnGenerationResponse> {
  if (!isRecord(raw)) return fail("returnGenerationResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "returned", "limits"], "returnGenerationResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "returnGenerationResponse.contract");
  if (!contract.ok) return contract;
  const returned = asBool(raw.returned, "returnGenerationResponse.returned");
  if (!returned.ok) return returned;
  const limits = parseLimits(raw.limits, "returnGenerationResponse.limits");
  if (!limits.ok) return limits;
  return { ok: true, value: { contract: contract.value, returned: returned.value, limits: limits.value } };
}

export function parseMyActivityRequest(raw: unknown): ContractResult<MyActivityRequest> {
  if (!isRecord(raw)) return fail("myActivity: must be an object");
  const forbidden = rejectForbidden(raw, "myActivity");
  if (!forbidden.ok) return forbidden;
  const keys = onlyKeys(raw, ["contract", "computerKey", "from", "to"], "myActivity");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "myActivity.contract");
  if (!contract.ok) return contract;
  const computerKey = parseComputerKey(raw.computerKey, "myActivity.computerKey");
  if (!computerKey.ok) return computerKey;
  const from = parseIsoTime(raw.from, "myActivity.from");
  if (!from.ok) return from;
  const to = parseIsoTime(raw.to, "myActivity.to");
  if (!to.ok) return to;
  if (from.value > to.value) return fail("myActivity.from: must not be later than to");
  return { ok: true, value: { contract: contract.value, computerKey: computerKey.value, from: from.value, to: to.value } };
}

function parseDayTotal(raw: unknown, path: string): ContractResult<DayTotal> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["day", ...DAY_COUNTS], path);
  if (!keys.ok) return keys;
  if (typeof raw.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)) return fail(`${path}.day: must be a date`);
  const total = { day: raw.day } as DayTotal;
  for (const field of DAY_COUNTS) {
    const count = asInt(raw[field], `${path}.${field}`);
    if (!count.ok) return count;
    total[field] = count.value;
  }
  return { ok: true, value: total };
}

function parseOwnComputer(raw: unknown, path: string): ContractResult<OwnComputer> {
  if (!isRecord(raw)) return fail(`${path}: must be an object`);
  const keys = onlyKeys(raw, ["machineName", "editor", "extensionVersion", "firstSeenAt", "lastSeenAt"], path);
  if (!keys.ok) return keys;
  const machineName = asString(raw.machineName, `${path}.machineName`, MAX_SHORT);
  if (!machineName.ok) return machineName;
  const editor = asEnum(raw.editor, EDITORS, `${path}.editor`);
  if (!editor.ok) return editor;
  const extensionVersion = asString(raw.extensionVersion, `${path}.extensionVersion`, MAX_SHORT);
  if (!extensionVersion.ok) return extensionVersion;
  const firstSeenAt = parseIsoTime(raw.firstSeenAt, `${path}.firstSeenAt`);
  if (!firstSeenAt.ok) return firstSeenAt;
  const lastSeenAt = parseIsoTime(raw.lastSeenAt, `${path}.lastSeenAt`);
  if (!lastSeenAt.ok) return lastSeenAt;
  return {
    ok: true,
    value: {
      machineName: machineName.value, editor: editor.value, extensionVersion: extensionVersion.value,
      firstSeenAt: firstSeenAt.value, lastSeenAt: lastSeenAt.value,
    },
  };
}

export function parseMyActivityResponse(raw: unknown): ContractResult<MyActivityResponse> {
  if (!isRecord(raw)) return fail("myActivityResponse: must be an object");
  const keys = onlyKeys(raw, ["contract", "blocked", "computers", "days", "events"], "myActivityResponse");
  if (!keys.ok) return keys;
  const contract = parseContract(raw.contract, "myActivityResponse.contract");
  if (!contract.ok) return contract;
  const blocked = asBool(raw.blocked, "myActivityResponse.blocked");
  if (!blocked.ok) return blocked;
  const computers = parseList(raw.computers, "myActivityResponse.computers", MAX_COMPUTERS, parseOwnComputer);
  if (!computers.ok) return computers;
  const days = parseList(raw.days, "myActivityResponse.days", MAX_DAYS, parseDayTotal);
  if (!days.ok) return days;
  const events = parseEventList(raw.events, "myActivityResponse.events");
  if (!events.ok) return events;
  if (blocked.value && (computers.value.length > 0 || days.value.length > 0 || events.value.length > 0)) return fail("myActivityResponse: must be empty while blocked");
  return { ok: true, value: { contract: contract.value, blocked: blocked.value, computers: computers.value, days: days.value, events: events.value } };
}
