// Pure helpers for bundled AI knowledge: IDE detection, user-level rule/skill generation, and offline doc lookup.

import type { Catalog } from "./catalog.ts";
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

/** Text returned by the `argano_bml_get_settings` LM tool, so agents in VS Code use the user's limits (REVIEW.md B6). */
export function aiSettingsReport(
  maxValidateRetries: unknown,
  includePromptComment: unknown,
  authorName: unknown = "",
  inlineCommentEveryLines: unknown = DEFAULT_INLINE_COMMENT_EVERY_LINES,
): string {
  const retries = Math.min(10, Math.max(1, Math.floor(typeof maxValidateRetries === "number" && Number.isFinite(maxValidateRetries) ? maxValidateRetries : 3)));
  const author = typeof authorName === "string" ? authorName.trim() : "";
  const payload: Record<string, unknown> = {
    maxValidateRetries: retries,
    includePromptComment: includePromptComment !== false,
    inlineCommentEveryLines: normalizeInlineCommentEveryLines(inlineCommentEveryLines),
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
): string {
  const retries = Math.max(1, Math.floor(Number.isFinite(maxValidateRetries) ? maxValidateRetries : 3));
  const counted = applyInlineCommentSetting(
    stripFrontmatter(baseRules).replace(/\*\*\d+\*\* validate-and-fix retries/, `**${retries}** validate-and-fix retries`),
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
    const sig = exact.entry.syntaxes.join("\n") || `${exact.name}()`;
    return `# ${exact.name}\n\n\`\`\`bml\n${sig}\n\`\`\`\n\n${exact.description ?? ""}`.trim();
  }
  const matches = catalog.functions().filter((fn) => fn.name.toLowerCase().includes(needle)).slice(0, 10);
  if (matches.length === 0) return `No BML function matching "${query}" found in the bundled catalog.`;
  return matches.map((fn) => `- **${fn.name}**: ${fn.entry.syntaxes[0] ?? `${fn.name}()`} — ${fn.description ?? ""}`).join("\n");
}

export function searchBmlTopics(topics: readonly TopicFile[], query: string): string {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return "Provide a search term.";
  const hits: string[] = [];
  for (const topic of topics) {
    const lower = topic.content.toLowerCase();
    if (!terms.every((t) => lower.includes(t))) continue;
    const lines = topic.content.split(/\r?\n/);
    const matching = lines.filter((line) => terms.some((t) => line.toLowerCase().includes(t))).slice(0, 6);
    hits.push(`## ${topic.name}\n${matching.join("\n")}`);
    if (hits.length >= 5) break;
  }
  return hits.length > 0 ? hits.join("\n\n") : `No matching BML topic found for "${query}".`;
}
