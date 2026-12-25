// The inline-comment setting for AI-written .bml code: its limits, and the rewrite of its bullet in the BML rules.

export const DEFAULT_INLINE_COMMENT_EVERY_LINES = 7;
const MAX_INLINE_COMMENT_EVERY_LINES = 50;

/** A whole number from 0 (no inline comments) to 50; anything that is not a finite number gives the default. */
export function normalizeInlineCommentEveryLines(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_INLINE_COMMENT_EVERY_LINES;
  return Math.min(MAX_INLINE_COMMENT_EVERY_LINES, Math.max(0, Math.floor(value)));
}

const INLINE_BULLET = /^- \*\*Inline comments:\*\*[^\r\n]*/m;
const VS_CODE_INLINE_NOTE = / In VS Code, call the `#bmlSettings` tool \(`argano_bml_get_settings`\) once:[^\n]*?replaces the \d+ above\./;

const OFF_BULLET =
  "- **Inline comments are off:** do not write inline comments in code you write or change (`argano.bml.ai.inlineCommentEveryLines` is `0`). Do not add to, rewrite or delete existing comments. The header comment is separate (Oracle header, library header, prompt history). If the user's prompt asks for comments, or for none, follow the prompt.";

/**
 * Writes the user's number into the shipped inline-comment bullet. With 0 the bullet becomes the "off" bullet.
 * Without the settings tool (Cursor, Antigravity) the tool sentence goes, because the number is already written in.
 */
export function applyInlineCommentSetting(rules: string, everyLines: number, keepToolNotes: boolean): string {
  if (everyLines === 0) return rules.replace(INLINE_BULLET, OFF_BULLET);
  const counted = rules.replace(/\*\*\d+\*\* lines of code/, `**${everyLines}** lines of code`);
  return keepToolNotes ? counted : counted.replace(VS_CODE_INLINE_NOTE, "");
}
