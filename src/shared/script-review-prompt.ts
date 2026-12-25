// The text sent to a model for a Script review, and the choice of which bundled topics go with it. Pure.
// What to look for lives in the Review criteria topic (resources/topics/36-script-review.md); the reply format lives here,
// so editing the topic can never break the panel.

import { KEEP_PRINTS_RULE } from "./debug-print-setting.ts";
import { REVIEW_CATEGORIES, REVIEW_SEVERITIES } from "./script-review.ts";
import type { ReviewFinding } from "./script-review.ts";

/** The bundled topic that holds the Review criteria. */
export const CRITERIA_TOPIC = "36-script-review.md";

/** Style and structure topics every review gets. */
export const ALWAYS_TOPICS = [
  "21-strings-split-join.md",
  "32-coding-standards.md",
  "33-anti-patterns.md",
  "34-oracle-bml-style.md",
  "35-conditionals-and-loops.md",
] as const;

export const MAX_EXTRA_TOPICS = 3;

/** Topics added when the code uses what they cover, in priority order. */
const TOPIC_TRIGGERS: readonly { topic: string; uses: RegExp }[] = [
  { topic: "11-data-tables-bmql.md", uses: /\bbmql\s*\(/i },
  { topic: "13-integrations-http.md", uses: /\burldata\s*\(/i },
  { topic: "19-json-arraysets.md", uses: /\bjson(put|get|arrayget|arrayappend|arraytostr)?\s*\(/i },
  { topic: "06-line-items.md", uses: /\btransactionLine\b/ },
  { topic: "20-collections.md", uses: /\b(dict|containskey|sizeofarray)\s*\(/i },
  { topic: "23-dates.md", uses: /\b(getdate|datetostr|strtojavadate|comparedates|adddays)\s*\(/i },
  { topic: "22-math-numbers-currency.md", uses: /\b(round|ceil|formatascurrency)\s*\(/i },
  { topic: "28-session-and-global-storage.md", uses: /\b(usersession(get|set)|globaldict(set|get|remove))\s*\(/i },
  { topic: "04-setting-attributes.md", uses: /\bsetattributevalue\s*\(/i },
  { topic: "16-file-attachments.md", uses: /\bgetattachmentdata\s*\(/i },
  { topic: "10-config-array-values-in-commerce.md", uses: /\bgetconfigattrvalue\s*\(/i },
];

/** Topic file names to send with the code: the always-on ones, then up to three that match what the code uses. */
export function selectReviewTopics(code: string, available: readonly string[]): string[] {
  const shipped = new Set(available);
  const always = ALWAYS_TOPICS.filter((t) => shipped.has(t));
  const extra = TOPIC_TRIGGERS.filter((t) => shipped.has(t.topic) && t.uses.test(code))
    .map((t) => t.topic)
    .filter((t) => !(ALWAYS_TOPICS as readonly string[]).includes(t))
    .slice(0, MAX_EXTRA_TOPICS);
  return [...always, ...extra];
}

/** A cautious guess (three characters a token) so a prompt that is too large is caught before it is sent. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export interface TopicText {
  name: string;
  text: string;
}

export interface ReviewPromptInput {
  criteria: string;
  topics: readonly TopicText[];
  code: string;
  /** The `-meta.json` text, or null when the script has none. */
  meta: string | null;
  /** What the editor's own rules already report, so the review does not repeat it. */
  diagnostics: readonly { line: number; message: string }[];
  /** `argano.bml.ai.inlineCommentEveryLines`; 0 means no inline comments. */
  inlineCommentEveryLines: number;
}

export function numbered(code: string): string {
  return code
    .split(/\r?\n/)
    .map((line, i) => `${String(i + 1).padStart(4)}| ${line}`)
    .join("\n");
}

function commentRule(everyLines: number): string {
  if (everyLines <= 0) return "Do not add inline comments to the rewrite.";
  return `In the rewrite, write about one comment line for every ${everyLines} lines of code: a short plain-English line above a block saying what it does or why. Never touch the existing comments you keep.`;
}

function replyFormat(): string {
  return [
    "Reply with only a JSON object and nothing else (no markdown fence, no prose), in this shape:",
    "{",
    '  "summary": "one sentence verdict",',
    '  "positives": ["what is already good, one short bullet each"],',
    `  "negatives": [{ "title": "short name", "severity": "${REVIEW_SEVERITIES.join(" | ")}", "category": "${REVIEW_CATEGORIES.join(" | ")}",`,
    '                  "impact": "one sentence on what it costs", "line": 12, "fix": "what to change" }],',
    '  "rewrite": { "code": "the full rewritten script", "why": ["why each change is better, tied to a negative"], "readability": ["how it reads better"] }',
    "}",
    '"line" is the 1-based line in the numbered code below, or null when the finding is about the whole script.',
  ].join("\n");
}

function rewriteRules(everyLines: number, standalone = false): string {
  const codeField = standalone ? '"code"' : '"rewrite.code"';
  return [
    "Rewrite rules:",
    ...(standalone ? [] : ['- If there are no negatives, set "negatives" to [] and "rewrite" to null. Do not rewrite code that has nothing to fix.']),
    "- Change only what a negative covers. The rewrite must keep the same behaviour, the same parameters and the same return type.",
    "- Add no new `util.` or `commerce.` calls and no new attributes. If a fix would change behaviour, report it as a negative and leave the code as it is.",
    "- Keep the header comment (every comment above the first line of code) unchanged.",
    KEEP_PRINTS_RULE,
    `- ${commentRule(everyLines)}`,
    `- ${codeField} has no line numbers. It must compile on Oracle CPQ; follow the BML rules in the topics.`,
  ].join("\n");
}

function topicsSection(topics: readonly TopicText[]): string {
  return topics.map((t) => `### ${t.name}\n${t.text.trim()}`).join("\n\n");
}

export function diagnosticsSection(diagnostics: ReviewPromptInput["diagnostics"]): string {
  if (diagnostics.length === 0) return "none reported";
  return diagnostics.map((d) => `- line ${d.line}: ${d.message}`).join("\n");
}

function findingsReplyFormat(): string {
  return [
    "Reply with only a JSON object and nothing else (no markdown fence, no prose), in this shape:",
    "{",
    '  "summary": "one sentence verdict",',
    '  "positives": ["what is already good, one short bullet each"],',
    `  "negatives": [{ "title": "short name", "severity": "${REVIEW_SEVERITIES.join(" | ")}", "category": "${REVIEW_CATEGORIES.join(" | ")}",`,
    '                  "impact": "one sentence on what it costs", "line": 12, "fix": "what to change" }]',
    "}",
    '"line" is the 1-based line in the numbered code below, or null when the finding is about the whole script.',
    "Do not include a rewritten script in this reply; a separate step handles the rewrite.",
  ].join("\n");
}

function rewriteReplyFormat(): string {
  return [
    "Reply with only a JSON object and nothing else (no markdown fence, no prose), in this shape:",
    "{",
    '  "code": "the full rewritten script",',
    '  "why": ["why each change is better, tied to a finding"],',
    '  "readability": ["how it reads better"]',
    "}",
  ].join("\n");
}

/** Part 1 of a two-step Script review: findings only (summary, positives, negatives), no rewrite. */
export function buildFindingsPrompt(input: ReviewPromptInput): string {
  return [
    "You review one Oracle CPQ BML script. Assume it already compiles and works; judge best practices, readability, ambiguity, unnecessary checks and maintainability.",
    "## Review criteria\n" + input.criteria.trim(),
    "## Reference topics\n" + topicsSection(input.topics),
    "## Already reported by the editor (do not repeat these)\n" + diagnosticsSection(input.diagnostics),
    "## Meta file\n" + (input.meta ?? "No meta file."),
    "## Output\n" + findingsReplyFormat(),
    "## Script (line numbers added for reference)\n" + numbered(input.code),
  ].join("\n\n");
}

export interface RewritePromptInput {
  topics: readonly TopicText[];
  code: string;
  meta: string | null;
  negatives: readonly ReviewFinding[];
  inlineCommentEveryLines: number;
}

function findingsSection(negatives: readonly ReviewFinding[]): string {
  return negatives
    .map((n, i) => `${i + 1}. [${n.severity}/${n.category}${n.line === null ? "" : `, line ${n.line}`}] ${n.title} — Impact: ${n.impact} — Fix: ${n.fix}`)
    .join("\n");
}

/** Part 2 of a two-step Script review: generates only the rewrite addressing the Part 1 findings. */
export function buildRewritePrompt(input: RewritePromptInput): string {
  return [
    "Rewrite this Oracle CPQ BML script to address only the review findings listed below.",
    "## Review findings to address\n" + findingsSection(input.negatives),
    "## Reference topics\n" + topicsSection(input.topics),
    "## Meta file\n" + (input.meta ?? "No meta file."),
    "## Output\n" + rewriteReplyFormat() + "\n\n" + rewriteRules(input.inlineCommentEveryLines, true),
    "## Script (line numbers added for reference)\n" + numbered(input.code),
  ].join("\n\n");
}

/** The full request for a Script review. */
export function buildReviewPrompt(input: ReviewPromptInput): string {
  return [
    "You review one Oracle CPQ BML script. Assume it already compiles and works; judge best practices, readability, ambiguity, unnecessary checks and maintainability.",
    "## Review criteria\n" + input.criteria.trim(),
    "## Reference topics\n" + topicsSection(input.topics),
    "## Already reported by the editor (do not repeat these)\n" + diagnosticsSection(input.diagnostics),
    "## Meta file\n" + (input.meta ?? "No meta file."),
    "## Output\n" + replyFormat() + "\n\n" + rewriteRules(input.inlineCommentEveryLines),
    "## Script (line numbers added for reference)\n" + numbered(input.code),
  ].join("\n\n");
}

export interface FixPromptInput {
  rewriteCode: string;
  errors: readonly string[];
  inlineCommentEveryLines: number;
}

/** Asks for a corrected rewrite after the CPQ server rejected it. */
export function buildFixPrompt(input: FixPromptInput): string {
  return [
    "The CPQ server rejected this BML rewrite. Fix only what the errors point to, keep the same behaviour, and add no new `util.` or `commerce.` calls.",
    "## Server errors\n" + input.errors.map((e) => `- ${e}`).join("\n"),
    "## Rejected code\n" + input.rewriteCode,
    `${commentRule(input.inlineCommentEveryLines)}`,
    'Reply with only a JSON object: { "code": "the full corrected script" }',
  ].join("\n\n");
}

/** Asks for the same answer again in the right shape. */
export function buildRepairPrompt(problem: string): string {
  return `Your last reply could not be used: ${problem}\nReply again with only the JSON object in the format described before, and nothing else.`;
}
