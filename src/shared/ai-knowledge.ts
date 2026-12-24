// Pure helpers for bundled AI knowledge: IDE detection, user-level rule/skill generation, and offline doc lookup.

import { applyDebugPrintSetting } from "./debug-print-setting.ts";
import type { Catalog } from "./catalog.ts";
import { functionMarkdown } from "./features/docs.ts";
import { DEFAULT_INLINE_COMMENT_EVERY_LINES, applyInlineCommentSetting, normalizeInlineCommentEveryLines } from "./inline-comments.ts";

export type IdeKind = "vscode" | "cursor" | "antigravity" | "unknown";

export interface TopicFile {
  name: string;
  content: string;
}

export function detectIde(appName: string): IdeKind {
  const lower = appName.toLowerCase();
  if (lower.includes("antigravity")) return "antigravity";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("visual studio code") || lower.includes("vs code")) return "vscode";
  return "unknown";
}

function forwardSlash(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, "").trim();
}

/** The VS Code-only sentence in bml.instructions.md; Cursor and Antigravity get the number written in instead. */
const VS_CODE_SETTINGS_NOTE = / In VS Code, call the `#bmlSettings` tool[^\n]*?replaces the \d+ above\./;
/** The VS Code-only `#bmlMetadata` sentence; other IDEs have no such tool and use the search patterns instead. */
/** The VS Code-only tools bullet; Cursor and Antigravity have none of these tools. */
const VS_CODE_TOOLS_LINE = /^- \*\*VS Code tools:\*\*[^\n]*\n/m;
const VS_CODE_METADATA_NOTE = / In VS Code, call the `#bmlMetadata` tool[^\n]*?returns the exact paths\./;
const VS_CODE_LOOKUP_NOTES = / \(`#bml(Docs|Function)`\)/g;

/** `argano.bml.ai.maxValidateRetries` as a whole number from 1 to 10; 3 when it is not a number. */
export function normalizeMaxValidateRetries(value: unknown): number {
  const count = typeof value === "number" && Number.isFinite(value) ? value : 3;
  return Math.min(10, Math.max(1, Math.floor(count)));
}

/** Text returned by the `argano_bml_get_settings` LM tool, so agents in VS Code use the user's limits (REVIEW.md B6). */
export function aiSettingsReport(
  maxValidateRetries: unknown,
  includePromptComment: unknown,
  authorName: unknown = "",
  inlineCommentEveryLines: unknown = DEFAULT_INLINE_COMMENT_EVERY_LINES,
  debugPrints: unknown = true,
): string {
  const retries = normalizeMaxValidateRetries(maxValidateRetries);
  const author = typeof authorName === "string" ? authorName.trim() : "";
  const payload: Record<string, unknown> = {
    maxValidateRetries: retries,
    includePromptComment: includePromptComment !== false,
    inlineCommentEveryLines: normalizeInlineCommentEveryLines(inlineCommentEveryLines),
    debugPrints: debugPrints !== false,
  };
  if (author !== "") payload.authorName = author;
  return JSON.stringify(payload);
}

export function composeAiRules(
  baseRules: string,
  promptRules: string,
  includePromptComment: boolean,
  maxValidateRetries = 3,
  keepToolNotes = false,
  authorName = "",
  inlineCommentEveryLines = DEFAULT_INLINE_COMMENT_EVERY_LINES,
  debugPrints = true,
): string {
  const retries = Math.max(1, Math.floor(Number.isFinite(maxValidateRetries) ? maxValidateRetries : 3));
  const counted = applyInlineCommentSetting(
    applyDebugPrintSetting(stripFrontmatter(baseRules), debugPrints, keepToolNotes).replace(/\*\*\d+\*\* validate-and-fix retries/, `**${retries}** validate-and-fix retries`),
    normalizeInlineCommentEveryLines(inlineCommentEveryLines),
    keepToolNotes,
  );
  // Claude Code keeps the tool notes (rewritten to MCP names by claude-setup.ts); Cursor and Antigravity have no such tools.
  const base = keepToolNotes
    ? counted
    : counted
    .replace(VS_CODE_SETTINGS_NOTE, "")
    .replace(VS_CODE_METADATA_NOTE, "")
    .replace(VS_CODE_LOOKUP_NOTES, "")
    .replace(VS_CODE_TOOLS_LINE, "");
  const author = authorName.trim();
  const authorNote = author !== "" ? `\n\n## Author comment\nWhen creating or editing a \`.bml\` file, include \`* Author: ${author}\` inside the top header comment block.` : "";
  if (!includePromptComment) return `${base}${authorNote}`;
  const cleanPrompt = keepToolNotes
    ? stripFrontmatter(promptRules)
    : stripFrontmatter(promptRules).replace(/ If `authorName` is configured in `#bmlSettings`, also include `\* Author: <authorName>` at the top of that comment block\./, "");
  return `${base}\n\n${cleanPrompt}${authorNote}`;
}

const ATTRIBUTE_LOOKUP_BANNER = [
  "## First action for commerce attribute names",
  "Open `<customer>/<environment>/metadata/<process>/common-variables.md` (from **BML: Analyze Code**), sorted by usage. `<process>` is a folder: search `**/metadata/*/common-variables.md`, never `**/metadata/common-variables.md`. Search `**/common-variables.md` before saying it is missing.",
  "Use only the folder of the script's own commerce process and never combine two processes. If the environment has several and the user named none, ask which one.",
  "System attributes are not in it: they are in `<customer>/<environment>/metadata/system-attributes.md`, and only they (and `_system_*`) go in `systemAttributes`.",
  "Do **not** open other workspace `.bml` or `-meta.json` files, for names or for patterns. Names come from that metadata (or `attributes.json`); patterns come from the bundled topics and the function catalog. Only the script being edited may be opened.",
  "",
].join("\n");

export function buildCursorSkill(extensionPath: string, rulesMarkdown: string): string {
  const base = forwardSlash(extensionPath);
  const body = stripFrontmatter(rulesMarkdown);
  return [
    "---",
    "name: argano-bml",
    "description: Offline Oracle CPQ BML rules and documentation bundled with the Argano Oracle CPQ BML extension. Use for any .bml file or BML question.",
    "---",
    "",
    `Bundled BML knowledge index: \`${base}/resources/ai/INDEX.md\``,
    `Topics folder: \`${base}/resources/topics/\``,
    `Function catalog: \`${base}/resources/catalog.json\``,
    "",
    ATTRIBUTE_LOOKUP_BANNER,
    body,
    "",
  ].join("\n");
}

export function buildAntigravityRule(extensionPath: string, rulesMarkdown: string): string {
  const base = forwardSlash(extensionPath);
  const body = stripFrontmatter(rulesMarkdown);
  return [
    "---",
    "trigger: always_on",
    "---",
    "",
    `Bundled BML knowledge index: \`${base}/resources/ai/INDEX.md\``,
    `Topics folder: \`${base}/resources/topics/\``,
    `Function catalog: \`${base}/resources/catalog.json\``,
    "",
    ATTRIBUTE_LOOKUP_BANNER,
    body,
    "",
  ].join("\n");
}

export function lookupBmlFunction(catalog: Catalog, query: string): string {
  const needle = query.trim().toLowerCase();
  if (!needle) return "Provide a BML function name to look up.";
  const exact = catalog.lookup(needle);
  if (exact) {
    return `# ${exact.name}\n\n${(exact.forms ?? [exact]).map(functionMarkdown).join("\n\n---\n\n")}`;
  }
  const matches = catalog.functions().filter((fn) => fn.name.toLowerCase().includes(needle)).slice(0, 10);
  if (matches.length === 0) return `No BML function matching "${query}" found in the bundled catalog.`;
  return matches.map((fn) => `- **${fn.name}**: ${fn.entry.syntaxes[0] ?? `${fn.name}()`} — ${fn.description ?? ""}`).join("\n");
}

const SEARCH_STOP = new Set(["a", "an", "and", "the", "of", "to", "in", "on", "for", "with", "how", "what", "is", "are", "do", "does", "bml", "oracle", "cpq", "example", "examples", "use", "using", "file", "md"]);
const SEARCH_MAX_CHARS = 6000;

function searchWords(text: string): string[] {
  return [...new Set((text.toLowerCase().match(/[a-z0-9_]+/g) ?? []).filter((w) => w.length > 1 && !SEARCH_STOP.has(w)))];
}

/** Splits a guide into its `#`/`##`/`###` sections. */
function topicSections(topic: TopicFile): { heading: string; body: string }[] {
  const out: { heading: string; body: string }[] = [];
  let current = { heading: topic.name, lines: [] as string[] };
  for (const line of topic.content.split(/\r?\n/)) {
    if (/^#{1,3} /.test(line) && current.lines.some((l) => l.trim() !== "")) {
      out.push({ heading: current.heading, body: current.lines.join("\n").trim() });
      current = { heading: line.replace(/^#+ /, ""), lines: [] };
    }
    current.lines.push(line);
  }
  out.push({ heading: current.heading, body: current.lines.join("\n").trim() });
  return out;
}

/**
 * Ranked search over the bundled guides: every section is scored by how many query words it contains, with extra
 * weight for the guide's name, title and tags. Returns the best whole sections (about 6,000 characters at most).
 * A guide's file name (`03-meta-json`) returns that guide. With no hit it lists the guides, so the next query can name one.
 */
export function searchBmlTopics(topics: readonly TopicFile[], query: string): string {
  const words = searchWords(query);
  if (words.length === 0) return "Provide a search term.";
  const byName = topics.find((t) => query.toLowerCase().includes(t.name.toLowerCase().replace(/\.md$/, "")));
  const scored: { topic: string; heading: string; body: string; score: number }[] = [];
  for (const topic of topics) {
    const head = `${topic.name} ${topic.content.split(/\r?\n/).slice(0, 3).join(" ")}`.toLowerCase();
    const topicBonus = words.filter((w) => head.includes(w)).length * 2 + (topic === byName ? 100 : 0);
    for (const section of topicSections(topic)) {
      const lower = `${section.heading}\n${section.body}`.toLowerCase();
      const hits = words.filter((w) => lower.includes(w)).length;
      const headingHits = words.filter((w) => section.heading.toLowerCase().includes(w)).length;
      if (hits === 0 && topic !== byName) continue;
      scored.push({ topic: topic.name, heading: section.heading, body: section.body, score: hits * 3 + headingHits * 2 + topicBonus });
    }
  }
  if (scored.length === 0) {
    const list = topics.map((t) => `- ${t.name}: ${(t.content.match(/^# (.+)$/m)?.[1] ?? "").trim()}`).join("\n");
    return `No guide mentions "${query}". Search again with one or two key words or a guide name, or follow the BML rules. Guides:\n${list}`;
  }
  scored.sort((a, b) => b.score - a.score);
  const parts: string[] = [];
  let size = 0;
  for (const hit of scored) {
    const text = `[${hit.topic}]\n${hit.body}`;
    if (parts.length > 0 && size + text.length > SEARCH_MAX_CHARS) break;
    parts.push(text.length > SEARCH_MAX_CHARS ? `${text.slice(0, SEARCH_MAX_CHARS)}\n...` : text);
    size += text.length;
  }
  return `${parts.join("\n\n")}\n\n(Best matches first. Use what is here; search again only for a different subject.)`;
}
