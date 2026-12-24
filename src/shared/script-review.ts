// The shape of a Script review and the checks on a model's reply. Pure: no VS Code, no model calls.
// The model is asked for JSON; anything that does not fit this shape is rejected so the panel layout can never break.

export const REVIEW_SEVERITIES = ["high", "medium", "low"] as const;
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];

export const REVIEW_CATEGORIES = ["readability", "maintainability", "ambiguity", "unnecessary-code", "performance", "risk"] as const;
export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

export interface ReviewFinding {
  title: string;
  severity: ReviewSeverity;
  category: ReviewCategory;
  /** One sentence on what the problem costs. */
  impact: string;
  /** 1-based line in the reviewed script, or null when the finding is about the whole script. */
  line: number | null;
  fix: string;
}

export interface ReviewRewrite {
  code: string;
  /** Why each change is better, tied to the findings. */
  why: string[];
  readability: string[];
}

export interface ScriptReview {
  summary: string;
  positives: string[];
  /** Sorted high, medium, low. */
  negatives: ReviewFinding[];
  /** Present only when there is at least one negative. */
  rewrite: ReviewRewrite | null;
}

export type ReviewParse = { ok: true; review: ScriptReview } | { ok: false; error: string };

type Obj = Record<string, unknown>;

export const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);
export const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** The JSON object in a reply, which may be wrapped in a markdown fence or surrounded by prose. */
export function extractJson(reply: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(reply);
  const candidate = fenced !== null ? fenced[1] : reply;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The reply has no JSON object.");
  return JSON.parse(candidate.slice(start, end + 1));
}

export function textList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every(isText)) throw new Error(`"${name}" must be a list of non-empty text.`);
  return value as string[];
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  const lowered = typeof value === "string" ? value.trim().toLowerCase() : "";
  const found = allowed.find((a) => a.toLowerCase() === lowered);
  if (found === undefined) throw new Error(`Unknown ${name} "${String(value)}"; use one of ${allowed.join(", ")}.`);
  return found;
}

function parseFinding(raw: unknown, index: number): ReviewFinding {
  if (!isObject(raw)) throw new Error(`Negative #${index + 1} is not an object.`);
  const { title, impact, fix, line } = raw;
  if (!isText(title) || !isText(impact) || !isText(fix)) throw new Error(`Negative #${index + 1} needs a title, impact and fix.`);
  if (line !== null && (typeof line !== "number" || !Number.isInteger(line) || line < 1)) throw new Error(`Negative #${index + 1} has a bad line; use a positive whole number or null.`);
  return {
    title,
    severity: oneOf(raw.severity, REVIEW_SEVERITIES, "severity"),
    category: oneOf(raw.category, REVIEW_CATEGORIES, "category"),
    impact,
    line,
    fix,
  };
}

function parseRewrite(raw: unknown): ReviewRewrite {
  if (!isObject(raw) || !isText(raw.code)) throw new Error("The reply lists issues but has no rewrite with code.");
  const why = textList(raw.why, "rewrite.why");
  if (why.length === 0) throw new Error("The rewrite must explain why it is better (rewrite.why is empty).");
  return { code: raw.code, why, readability: textList(raw.readability ?? [], "rewrite.readability") };
}

function bySeverity(negatives: ReviewFinding[]): ReviewFinding[] {
  const rank = (f: ReviewFinding): number => REVIEW_SEVERITIES.indexOf(f.severity);
  return negatives.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map(({ f }) => f);
}

function buildReview(raw: unknown, allowMissingRewrite: boolean): ScriptReview {
  if (!isObject(raw)) throw new Error("The reply is not a JSON object.");
  if (!isText(raw.summary)) throw new Error('"summary" must be non-empty text.');
  if (!Array.isArray(raw.negatives)) throw new Error('"negatives" must be a list.');
  const negatives = bySeverity(raw.negatives.map(parseFinding));
  const rewrite = allowMissingRewrite || negatives.length === 0 ? null : parseRewrite(raw.rewrite);
  return {
    summary: raw.summary,
    positives: textList(raw.positives ?? [], "positives"),
    negatives,
    rewrite,
  };
}

/** Reads a model's combined review reply. On failure the error says what to fix, so it can go back to the model. */
export function parseReviewReply(reply: string): ReviewParse {
  try {
    return { ok: true, review: buildReview(extractJson(reply), false) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Reads a Part 1 findings-only reply: summary, positives and negatives, with no rewrite yet. */
export function parseFindingsReply(reply: string): ReviewParse {
  try {
    return { ok: true, review: { ...buildReview(extractJson(reply), true), rewrite: null } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type RewriteParse = { ok: true; rewrite: ReviewRewrite } | { ok: false; error: string };

/** Reads a Part 2 rewrite reply: `{ code, why, readability }`. */
export function parseRewriteReply(reply: string): RewriteParse {
  try {
    return { ok: true, rewrite: parseRewrite(extractJson(reply)) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type CodeParse = { ok: true; code: string } | { ok: false; error: string };

/** Reads the reply to a "fix this rewrite" request: a JSON object with a non-empty `code`. */
export function parseCodeReply(reply: string): CodeParse {
  try {
    const raw = extractJson(reply);
    if (!isObject(raw) || !isText(raw.code)) throw new Error('The reply must be a JSON object with a non-empty "code".');
    return { ok: true, code: raw.code };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export interface SizeMetrics {
  linesBefore: number;
  linesAfter: number;
  charsBefore: number;
  charsAfter: number;
  /** Positive when the rewrite is shorter, negative when longer. */
  linesSavedPercent: number;
  charsSavedPercent: number;
}

function lineCount(text: string): number {
  if (text === "") return 0;
  return text.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

function savedPercent(before: number, after: number): number {
  return before === 0 ? 0 : Math.round(((before - after) / before) * 1000) / 10;
}

/** Computed here from the two texts; never taken from the model. */
export function sizeMetrics(before: string, after: string): SizeMetrics {
  const [linesBefore, linesAfter] = [lineCount(before), lineCount(after)];
  return {
    linesBefore,
    linesAfter,
    charsBefore: before.length,
    charsAfter: after.length,
    linesSavedPercent: savedPercent(linesBefore, linesAfter),
    charsSavedPercent: savedPercent(before.length, after.length),
  };
}
