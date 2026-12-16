// Markdown escaping helpers for untrusted workspace or server text rendered in trusted hovers and completions.

const MARKDOWN_SPECIAL = /[\\`*_\[\]()<>|]/g;

/** Escapes Markdown control characters so untrusted text cannot inject links, command URIs, HTML, or table breaks. */
export function escapeMarkdown(text: string): string {
  return text.replace(MARKDOWN_SPECIAL, (ch) => `\\${ch}`);
}

function longestBacktickRun(text: string): number {
  let max = 0;
  for (const match of text.matchAll(/`+/g)) {
    if (match[0].length > max) max = match[0].length;
  }
  return max;
}

/** Wraps text in a single-line Markdown inline code span using a fence longer than any backtick run inside `text`. */
export function inlineCode(text: string): string {
  const singleLine = text.replace(/[\r\n]+/g, " ");
  const fence = "`".repeat(longestBacktickRun(singleLine) + 1);
  const pad = singleLine.startsWith("`") || singleLine.endsWith("`") || singleLine.startsWith(" ") || singleLine.endsWith(" ") ? " " : "";
  return `${fence}${pad}${singleLine}${pad}${fence}`;
}

/** Wraps text in a fenced Markdown code block whose backtick fence cannot be closed by `text`. */
export function codeBlock(lang: string, text: string): string {
  const fence = "`".repeat(Math.max(3, longestBacktickRun(text) + 1));
  return `${fence}${lang}\n${text}\n${fence}`;
}
