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
  /** The text CPQ had when it was downloaded, or the last one deployed from here. Missing for a new script. */
  server?: Confirmed & { from: "download" | "deploy" };
  /** Saved to CPQ after `server` and not deployed yet. */
  saved?: Confirmed;
  validated?: Confirmed;
  failed?: Confirmed & { action: ServerAction; reason: string };
}

export type ScriptStage = "unknown" | "notValidated" | "failed" | "validated" | "saved" | "downloaded" | "deployed";

export interface ScriptStatus {
  stage: ScriptStage;
  /** Created here, and neither downloaded nor deployed yet. */
  isNew: boolean;
}

export interface ActionResult {
  action: ServerAction;
  hash: string;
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
export function afterDownload(hash: string, at: string, envName: string): ScriptRecord {
  return { version: 2, envName, server: { hash, at, from: "download" } };
}

export function afterResult(record: ScriptRecord | undefined, result: ActionResult): ScriptRecord {
  const { action, hash, at, envName, passed } = result;
  const next: ScriptRecord = { ...record, version: 2, envName };
  if (!passed) return { ...next, failed: { hash, at, action, reason: result.reason ?? "" } };
  delete next.failed;
  next.validated = { hash, at };
  if (action === "save") next.saved = { hash, at };
  if (action === "deploy") {
    next.server = { hash, at, from: "deploy" };
    delete next.saved;
  }
  return next;
}

/** `environmentDownloaded`: the environment's code was downloaded on this computer, so a script without a record was created here. */
export function scriptStatus(record: ScriptRecord | undefined, hashes: readonly string[], environmentDownloaded: boolean): ScriptStatus {
  if (record === undefined) return environmentDownloaded ? { stage: "notValidated", isNew: true } : { stage: "unknown", isNew: false };
  const is = (part: Confirmed | undefined): boolean => part !== undefined && hashes.includes(part.hash);
  const isNew = record.server === undefined;
  if (is(record.failed)) return { stage: "failed", isNew };
  if (is(record.saved)) return { stage: "saved", isNew };
  if (is(record.server)) {
    // After a save of other text, CPQ holds that text: this one is known to be valid but has to be saved again.
    if (record.saved !== undefined) return { stage: "validated", isNew };
    return { stage: record.server?.from === "deploy" ? "deployed" : "downloaded", isNew };
  }
  return { stage: is(record.validated) ? "validated" : "notValidated", isNew };
}

export type StatusColor = "orange" | "red" | "blue" | "purple" | "green" | "grey";

export interface StatusPresentation {
  /** At most two characters: N = new, M = modified, then V = validated, S = saved to CPQ, ! = failed. */
  mark: string;
  color: StatusColor;
  words: string;
  tooltip: string;
}

const STAGES: Readonly<Record<ScriptStage, { suffix: string; color: StatusColor; words: string }>> = {
  unknown: { suffix: "?", color: "grey", words: "Status not known" },
  notValidated: { suffix: "", color: "orange", words: "Not validated" },
  failed: { suffix: "!", color: "red", words: "Validation failed" },
  validated: { suffix: "V", color: "blue", words: "Validated, not saved to CPQ" },
  saved: { suffix: "S", color: "purple", words: "Saved to CPQ, not deployed" },
  downloaded: { suffix: "✓", color: "green", words: "Same as CPQ" },
  deployed: { suffix: "✓", color: "green", words: "Deployed" },
};
const FAILED_WORDS: Readonly<Record<ServerAction, string>> = { validate: "Validation failed", save: "Save to CPQ failed", deploy: "Deploy failed" };

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** True when the script still has a step to go before it is deployed. */
export function needsWork(status: ScriptStatus): boolean {
  return status.stage !== "unknown" && status.stage !== "downloaded" && status.stage !== "deployed";
}

export function presentStatus(status: ScriptStatus, record: ScriptRecord | undefined): StatusPresentation {
  const { stage, isNew } = status;
  const { suffix, color } = STAGES[stage];
  const failed = stage === "failed" ? record?.failed : undefined;
  const words = failed === undefined ? STAGES[stage].words : FAILED_WORDS[failed.action];
  const mark = needsWork(status) ? `${isNew ? "N" : "M"}${suffix}` : suffix;
  return { mark, color, words, tooltip: tooltipOf(status, words, record) };
}

function tooltipOf(status: ScriptStatus, words: string, record: ScriptRecord | undefined): string {
  if (status.stage === "unknown") return `${words}. Run ${setupStepTitle("downloadEnvironment")} in BML: Manage Customer Environments.`;
  const lines = [needsWork(status) ? `${status.isNew ? "New script" : "Modified script"}: ${words}` : words];
  if (record === undefined) return lines[0];
  const on = (part: Confirmed): string => `${record.envName} on ${formatTimestamp(part.at)}`;
  const { failed, saved, server, validated } = record;
  if (status.stage === "failed" && failed !== undefined) lines.push(`Tried on ${on(failed)}${failed.reason === "" ? "" : `: ${failed.reason}`}`);
  if (status.stage === "validated" && validated !== undefined) lines.push(`Last validated on ${on(validated)}`);
  if (saved !== undefined) lines.push(`Last saved to ${on(saved)}`);
  if (server !== undefined && server.hash !== "") lines.push(server.from === "deploy" ? `Last deployed to ${on(server)}` : `Downloaded from ${on(server)}`);
  return lines.join("\n");
}

/** What Save, Deploy and the pre-publish check need to know: did CPQ accept exactly this text? */
export type FileValidationStatus = "clean" | "dirty" | "failed" | "unknown";

export function validationStatusOf(status: ScriptStatus, record: ScriptRecord | undefined): FileValidationStatus {
  if (record === undefined) return "unknown";
  if (status.stage === "failed") return "failed";
  return status.stage === "notValidated" ? "dirty" : "clean";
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
  return old.lastResult === "failed" ? { ...base, failed: { ...part, action: "validate", reason: "" } } : { ...base, validated: part };
}
