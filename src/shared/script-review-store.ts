// The Saved review file: the last Script review of each script, with its rewrite. Pure: the client reads and writes the text.
// The file holds customer code, so AI assistants must never read it (claude-hook-policy.ts blocks it).

import { createHash } from "node:crypto";
import { parseFindingsReply, parseReviewReply } from "./script-review.ts";
import type { ScriptReview, SizeMetrics } from "./script-review.ts";
import type { RewriteCheck } from "./script-review-checks.ts";

export const REVIEW_STORE_FILE = "script-reviews.json";
export const REVIEW_STORE_VERSION = 1;
export const MAX_STORED_REVIEWS = 100;

export interface CompileOutcome {
  /** `not-checked` when the CPQ server could not be asked (prod, no saved password, loose script, unreachable). */
  status: "passed" | "failed" | "not-checked";
  /** `Customer / Environment` the check ran on. */
  environment?: string;
  errors: string[];
  /** Why it was not checked. */
  reason?: string;
}

export interface StoredReview {
  /** ISO time the review ran. */
  reviewedAt: string;
  model: { name: string; vendor: string };
  /** Hash of the script text that was reviewed. */
  codeHash: string;
  review: ScriptReview;
  size: SizeMetrics | null;
  rewriteHash: string | null;
  /** Local checks on the rewrite; null when there is no rewrite. */
  checks: RewriteCheck | null;
  compile: CompileOutcome | null;
  appliedAt: string | null;
}

export interface ReviewStore {
  version: number;
  reviews: Record<string, StoredReview>;
  /** Entries this version could not read (for example from a newer build), kept exactly as they were so a write never loses them. */
  unreadable?: Record<string, unknown>;
}

export interface StoreParse {
  store: ReviewStore;
  /** Set when the file cannot be used; the caller must not overwrite it. */
  problem: string | null;
  /** Keys of entries that no longer fit the format. They are not in `store.reviews`; they are kept as they were in `store.unreadable`. */
  skipped: string[];
}

export type ReviewState = "current" | "changed" | "applied";

export function emptyStore(): ReviewStore {
  return { version: REVIEW_STORE_VERSION, reviews: {} };
}

/** Hash of script text with line endings ignored: the editor may hold CRLF where the model wrote LF. */
export function hashText(text: string): string {
  return createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16);
}

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");
const isNumbers = (raw: Obj, keys: readonly string[]): boolean => keys.every((k) => typeof raw[k] === "number");

const SIZE_KEYS = ["linesBefore", "linesAfter", "charsBefore", "charsAfter", "linesSavedPercent", "charsSavedPercent"] as const;

function validCompile(value: unknown): boolean {
  if (value === null) return true;
  return isObject(value) && ["passed", "failed", "not-checked"].includes(String(value.status)) && isStringList(value.errors);
}

function validChecks(value: unknown): boolean {
  return value === null || (isObject(value) && isStringList(value.errors) && isStringList(value.warnings));
}

/** The entry, with its review re-checked by the same validator the model's reply goes through; null if it does not fit. */
function parseEntry(raw: unknown): StoredReview | null {
  if (!isObject(raw) || typeof raw.reviewedAt !== "string" || typeof raw.codeHash !== "string") return null;
  if (!isObject(raw.model) || typeof raw.model.name !== "string" || typeof raw.model.vendor !== "string") return null;
  if (raw.size !== null && !(isObject(raw.size) && isNumbers(raw.size, SIZE_KEYS))) return null;
  if (!validCompile(raw.compile) || !validChecks(raw.checks)) return null;
  if (raw.rewriteHash !== null && typeof raw.rewriteHash !== "string") return null;
  if (raw.appliedAt !== null && typeof raw.appliedAt !== "string") return null;
  const hasRewrite = isObject(raw.review) && raw.review.rewrite != null;
  const review = hasRewrite ? parseReviewReply(JSON.stringify(raw.review)) : parseFindingsReply(JSON.stringify(raw.review));
  return review.ok ? { ...(raw as unknown as StoredReview), review: review.review } : null;
}

/** Reads the file text. `null` or blank means no file yet. */
export function parseReviewStore(text: string | null): StoreParse {
  if (text === null || text.trim() === "") return { store: emptyStore(), problem: null, skipped: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { store: emptyStore(), problem: `The file is not valid JSON and could not be read (${error instanceof Error ? error.message : String(error)}).`, skipped: [] };
  }
  if (!isObject(raw) || !isObject(raw.reviews)) return { store: emptyStore(), problem: 'The file has no "reviews" object.', skipped: [] };
  if (raw.version !== REVIEW_STORE_VERSION) return { store: emptyStore(), problem: `The file is format version ${String(raw.version)}; this extension reads version ${REVIEW_STORE_VERSION}.`, skipped: [] };
  const store = emptyStore();
  const skipped: string[] = [];
  const unreadable: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw.reviews)) {
    const entry = parseEntry(value);
    if (entry === null) {
      skipped.push(key);
      unreadable[key] = value;
    } else store.reviews[key] = entry;
  }
  if (skipped.length > 0) store.unreadable = unreadable;
  return { store, problem: null, skipped };
}

/** Pretty-printed with sorted keys, so git diffs and merges stay readable. */
export function serializeReviewStore(store: ReviewStore): string {
  const all: Record<string, unknown> = { ...store.unreadable, ...store.reviews };
  const reviews: Record<string, unknown> = {};
  for (const key of Object.keys(all).sort()) reviews[key] = all[key];
  return `${JSON.stringify({ version: store.version, reviews }, null, 2)}\n`;
}

/** Adds or replaces one script's review, and drops the oldest reviews beyond the cap. */
export function putReview(store: ReviewStore, key: string, entry: StoredReview, cap = MAX_STORED_REVIEWS): ReviewStore {
  const reviews = { ...store.reviews, [key]: entry };
  const oldestFirst = Object.keys(reviews).sort((a, b) => reviews[a].reviewedAt.localeCompare(reviews[b].reviewedAt));
  for (const key of oldestFirst.slice(0, Math.max(0, oldestFirst.length - cap))) delete reviews[key];
  const { [key]: _replaced, ...unreadable } = store.unreadable ?? {};
  return Object.keys(unreadable).length === 0 ? { version: store.version, reviews } : { version: store.version, reviews, unreadable };
}

export function clearReviews(_store: ReviewStore): ReviewStore {
  return emptyStore();
}

/** `code`: the text now in the editor, which can have a new Change log line. */
export function markApplied(entry: StoredReview, at: string, code: string): StoredReview {
  return { ...entry, appliedAt: at, rewriteHash: hashText(code) };
}

/** Whether the script is still the reviewed text, already holds the rewrite, or has moved on. */
export function reviewState(entry: StoredReview, currentCode: string): ReviewState {
  const hash = hashText(currentCode);
  if (hash === entry.codeHash) return "current";
  return entry.rewriteHash !== null && hash === entry.rewriteHash ? "applied" : "changed";
}

/** `19 Dec 2026, 06:31` in the given time zone (the machine's own when omitted). */
export function formatReviewTime(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(iso));
}

export function issueCountText(count: number): string {
  if (count === 0) return "no issues";
  return count === 1 ? "1 issue" : `${count} issues`;
}

/** The line shown in the Review button's tooltip. */
export function describeLastReview(entry: StoredReview, timeZone?: string): string {
  return `Last review: ${formatReviewTime(entry.reviewedAt, timeZone)}, ${issueCountText(entry.review.negatives.length)}`;
}
