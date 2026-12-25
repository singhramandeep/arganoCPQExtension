// How far a script's current code and Meta file have got: not validated, validated, saved to CPQ or deployed.
// It comes only from what this computer downloaded and what CPQ answered to Validate, Save and Deploy; nothing here asks the server.

import { createHash } from "node:crypto";
import { setupStepTitle } from "./environment-setup.ts";

export type ServerAction = "validate" | "save" | "deploy";

interface Confirmed {
  hash: string;
  at: string;
}

/** What this computer knows about one script. Each part holds the last text that had that result. */
export interface ScriptRecord {
  version: 2;
  envName: string;
  /**
   * The text CPQ had when it was downloaded, or the last one deployed from here. Missing for a new script.
   * `alone`: only this script was fetched, so it says nothing about the other scripts of the environment.
   */
  server?: Confirmed & { from: "download" | "deploy"; alone?: true };
  /** Saved to CPQ after `server` and not deployed yet. */
  saved?: Confirmed;
  validated?: Confirmed;
  /** The texts CPQ refused, newest first, so going back to one of them shows it again. */
  failures?: Failure[];
}

interface Failure extends Confirmed {
  action: ServerAction;
  reason: string;
}

const MAX_FAILURES = 20;

export type ScriptStage = "unknown" | "notValidated" | "failed" | "validated" | "saved" | "downloaded" | "deployed";

/** new: created here, neither downloaded nor deployed yet. unknown: CPQ may have it, but nothing was downloaded here. */
export type ScriptOrigin = "new" | "modified" | "unchanged" | "unknown";

export interface ScriptStatus {
  stage: ScriptStage;
  origin: ScriptOrigin;
  /** CPQ holds exactly this text, saved or deployed. */
  onServer: boolean;
  /** Set when the stage is "failed". */
  failure?: Failure;
}

export interface ActionResult {
  action: ServerAction;
  /** From `scriptHashes`, for the text that was sent. */
  hashes: readonly string[];
  at: string;
  envName: string;
  passed: boolean;
  /** Why it failed. */
  reason?: string;
}

function hashOf(bmlText: string, metaText: string | null): string {
  return createHash("sha256").update(bmlText).update("\0").update(metaText ?? "").digest("hex");
}

/**
 * The hashes that stand for this text: first the one to store, which ignores the kind of line endings, then the one
 * that version 0.1.95 and earlier stored.
 */
export function scriptHashes(bmlText: string, metaText: string | null): string[] {
  const unix = (text: string): string => text.replace(/\r\n/g, "\n");
  return [hashOf(unix(bmlText), metaText === null ? null : unix(metaText)), hashOf(bmlText, metaText)];
}

/** A downloaded file is what CPQ has, so nothing older counts. */
export function afterDownload(hash: string, at: string, envName: string, alone = false): ScriptRecord {
  return { version: 2, envName, server: { hash, at, from: "download", ...(alone ? { alone } : {}) } };
}

/** For a script that the newest download of its environment does not have. One that was only saved keeps its status. */
export function afterMissingFromDownload(record: ScriptRecord): ScriptRecord {
  if (record.server === undefined) return record;
  const { envName, validated, failures } = record;
  return { version: 2, envName, ...(validated && { validated }), ...(failures && { failures }) };
}

export function afterResult(record: ScriptRecord | undefined, result: ActionResult): ScriptRecord {
  const { action, hashes, at, envName, passed } = result;
  const hash = hashes[0];
  const others = (record?.failures ?? []).filter((f) => !hashes.includes(f.hash));
  const next: ScriptRecord = { ...record, version: 2, envName, failures: others };
  if (!passed) return { ...next, failures: [{ hash, at, action, reason: result.reason ?? "" }, ...others].slice(0, MAX_FAILURES) };
  next.validated = { hash, at };
  if (action === "save") {
    // Saving what is already deployed leaves nothing to deploy.
    if (record?.server !== undefined && hashes.includes(record.server.hash)) delete next.saved;
    else next.saved = { hash, at };
  }
  if (action === "deploy") {
    next.server = { hash, at, from: "deploy" };
    delete next.saved;
  }
  return next;
}

/** Whether CPQ has a script, in any version. */
export type ServerPresence = "present" | "absent" | "unknown";

export function serverPresence(record: ScriptRecord | undefined, environmentDownloaded: boolean): ServerPresence {
  if (record?.saved !== undefined) return "present";
  // A record of 0.1.95 or earlier that was only validated has an empty hash: that is no proof either way.
  if (record?.server !== undefined) return record.server.hash === "" ? "unknown" : "present";
  return environmentDownloaded ? "absent" : "unknown";
}

/** `environmentDownloaded`: the environment's code was downloaded on this computer, so a script without a record was created here. */
export function scriptStatus(record: ScriptRecord | undefined, hashes: readonly string[], environmentDownloaded: boolean): ScriptStatus {
  const is = (part: Confirmed | undefined): boolean => part !== undefined && hashes.includes(part.hash);
  const { server, saved, validated, failures = [] } = record ?? {};
  const onServer = is(saved ?? server);
  let origin: ScriptOrigin = onServer && saved === undefined ? "unchanged" : "modified";
  if (server === undefined) origin = environmentDownloaded ? "new" : "unknown";
  const failure = failures.find(is);
  const stage = (): ScriptStage => {
    if (failure !== undefined) return "failed";
    if (is(saved)) return "saved";
    if (origin === "unchanged") return server?.from === "deploy" ? "deployed" : "downloaded";
    // Undone after a save of other text: this text is known to be valid but has to be saved again.
    if (is(validated) || is(server)) return "validated";
    return origin === "unknown" ? "unknown" : "notValidated";
  };
  return { stage: stage(), origin, onServer, ...(failure && { failure }) };
}

export type StatusColor = "orange" | "red" | "blue" | "purple" | "green" | "grey";

export interface StatusPresentation {
  /** At most two characters: N = new, M = modified (neither when that is not known, or nothing changed), then V = validated, S = saved to CPQ, ! = failed. */
  mark: string;
  color: StatusColor;
  words: string;
  tooltip: string;
}

/** The VS Code theme colour of each status colour. */
export const STATUS_THEME_COLORS: Readonly<Record<StatusColor, string>> = {
  orange: "charts.orange",
  red: "charts.red",
  blue: "charts.blue",
  purple: "charts.purple",
  green: "charts.green",
  grey: "disabledForeground",
};

const SUFFIXES = {
  V: "CPQ validated this text.",
  S: "Saved to CPQ.",
  "!": "The last Validate, Save or Deploy of this text failed.",
  "✓": "CPQ has exactly this text, and nothing waits to be deployed.",
  "?": "Not known, because the code of this environment was not downloaded on this computer.",
} as const;

interface Stage {
  suffix: keyof typeof SUFFIXES | "";
  color: StatusColor;
  words: string;
  /** What the legend says about it. */
  meaning: string;
}

const STAGES: Readonly<Record<ScriptStage, Stage>> = {
  notValidated: { suffix: "", color: "orange", words: "Not validated", meaning: "This text was not checked by CPQ yet." },
  failed: { suffix: "!", color: "red", words: "Validation failed", meaning: "CPQ refused this text. The tooltip says why." },
  validated: { suffix: "V", color: "blue", words: "Validated, not saved to CPQ", meaning: "CPQ accepts this text, but does not have it yet." },
  saved: { suffix: "S", color: "purple", words: "Saved to CPQ, not deployed", meaning: "CPQ has this text, but does not use it until you deploy." },
  downloaded: { suffix: "✓", color: "green", words: "Same as CPQ", meaning: "Not changed since the download." },
  deployed: { suffix: "✓", color: "green", words: "Deployed", meaning: "This text was deployed from this computer." },
  unknown: { suffix: "?", color: "grey", words: "Status not known", meaning: "Download the code of the environment to see the status." },
};
const FAILED_WORDS: Readonly<Record<ServerAction, string>> = { validate: "Validation failed", save: "Save to CPQ failed", deploy: "Deploy failed" };

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const ORIGINS: Readonly<Record<ScriptOrigin, { mark: string; words: string; meaning?: string }>> = {
  new: { mark: "N", words: "New script: ", meaning: "New: created here and not deployed yet." },
  modified: { mark: "M", words: "Modified script: ", meaning: "Modified: changed since it was downloaded or deployed." },
  unchanged: { mark: "", words: "" },
  unknown: { mark: "", words: "" },
};

export function isUndeployed(status: ScriptStatus): boolean {
  return status.stage !== "unknown" && status.origin !== "unchanged";
}

/** True when a download can replace a change that CPQ does not have. */
export function isLostByDownload(status: ScriptStatus, record: ScriptRecord): boolean {
  return !status.onServer && (status.origin !== "new" || record.saved !== undefined);
}

export function presentStatus(status: ScriptStatus, record: ScriptRecord | undefined): StatusPresentation {
  const { stage, origin, failure } = status;
  const { suffix, color } = STAGES[stage];
  const words = failure === undefined ? STAGES[stage].words : FAILED_WORDS[failure.action];
  return { mark: `${ORIGINS[origin].mark}${suffix}`, color, words, tooltip: tooltipOf(status, words, record) };
}

export interface StatusLegendRow {
  marks: string[];
  color: StatusColor;
  words: string[];
  meaning: string;
}

/** Every status with the marks it can have, for the legend. */
export function statusLegend(): StatusLegendRow[] {
  return (Object.keys(STAGES) as ScriptStage[]).map((stage) => {
    const { suffix, color, words, meaning } = STAGES[stage];
    // What CPQ has is neither new nor modified, and without a download that is not known.
    const alone = suffix === "✓" || suffix === "?";
    const origins = alone ? [""] : [ORIGINS.new.mark, ORIGINS.modified.mark, ...(suffix === "" ? [] : [""])];
    return { marks: origins.map((origin) => `${origin}${suffix}`), color, words: stage === "failed" ? Object.values(FAILED_WORDS) : [words], meaning };
  });
}

/** What each letter or sign of a mark means, for the legend. */
export function markLegend(): { mark: string; meaning: string }[] {
  const origins = Object.values(ORIGINS).flatMap(({ mark, meaning }) => (meaning === undefined ? [] : [{ mark, meaning }]));
  return [...origins, ...Object.entries(SUFFIXES).map(([mark, meaning]) => ({ mark, meaning }))];
}

function tooltipOf(status: ScriptStatus, words: string, record: ScriptRecord | undefined): string {
  if (status.stage === "unknown") return `${words}. Run ${setupStepTitle("downloadEnvironment")} in BML: Manage Customer Environments.`;
  const lines = [`${ORIGINS[status.origin].words}${words}`];
  if (record === undefined) return lines[0];
  const on = (part: Confirmed): string => `${record.envName} on ${formatTimestamp(part.at)}`;
  const { saved, server, validated } = record;
  const { failure } = status;
  if (failure !== undefined) lines.push(`Tried on ${on(failure)}${failure.reason === "" ? "" : `: ${failure.reason}`}`);
  if (status.stage === "validated" && validated !== undefined) lines.push(`Last validated on ${on(validated)}`);
  if (saved !== undefined) lines.push(`Last saved to ${on(saved)}`);
  if (server !== undefined && server.hash !== "") lines.push(server.from === "deploy" ? `Last deployed to ${on(server)}` : `Downloaded from ${on(server)}`);
  if (status.origin === "unknown") lines.push(`Run ${setupStepTitle("downloadEnvironment")} to see whether it is new or modified`);
  return lines.join("\n");
}

/** What Save, Deploy and the pre-publish check need to know: did CPQ accept exactly this text? */
export type FileValidationStatus = "clean" | "dirty" | "failed" | "unknown";

export function validationStatusOf(status: ScriptStatus, record: ScriptRecord | undefined): FileValidationStatus {
  if (record === undefined) return "unknown";
  if (status.stage === "failed") return "failed";
  return status.stage === "notValidated" || status.stage === "unknown" ? "dirty" : "clean";
}

interface OldRecord {
  hash: string;
  verifiedAt: string;
  envName: string;
  source: "downloaded" | "validated";
  lastResult: "passed" | "failed";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Reads a stored record. Version 0.1.95 and earlier did not note whether a validated script was new, so it counts as
 * modified until the next download. Undefined when the value is not a record.
 */
export function migrateRecord(value: unknown): ScriptRecord | undefined {
  if (!isRecord(value)) return undefined;
  if (value.version === 2 && typeof value.envName === "string") return value as unknown as ScriptRecord;
  if (typeof value.hash !== "string" || typeof value.verifiedAt !== "string" || typeof value.envName !== "string") return undefined;
  const old = value as unknown as OldRecord;
  const part = { hash: old.hash, at: old.verifiedAt };
  if (old.source === "downloaded") return afterDownload(old.hash, old.verifiedAt, old.envName);
  const base: ScriptRecord = { version: 2, envName: old.envName, server: { hash: "", at: old.verifiedAt, from: "download" } };
  return old.lastResult === "failed" ? { ...base, failures: [{ ...part, action: "validate", reason: "" }] } : { ...base, validated: part };
}
