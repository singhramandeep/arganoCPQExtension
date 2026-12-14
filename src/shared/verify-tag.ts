// `//VERIFY_VARIABLE` line tags left on AI-generated BML until a person checks the variable names.

const TAG_RE = /[ \t]*\/\/\s*VERIFY_VARIABLE\b.*$/;

function lineAt(source: string, offset: number): { start: number; end: number } {
  const start = offset === 0 ? 0 : source.lastIndexOf("\n", offset - 1) + 1;
  const newline = source.indexOf("\n", offset);
  const end = newline === -1 ? source.length : newline;
  return { start, end: source[end - 1] === "\r" ? end - 1 : end };
}

export function hasVerifyTagOnLine(source: string, offset: number): boolean {
  const { start, end } = lineAt(source, offset);
  return TAG_RE.test(source.slice(start, end));
}

/** The source without the tag comment on the line of `offset`; null when that line has no tag. */
export function removeVerifyTagOnLine(source: string, offset: number): string | null {
  const { start, end } = lineAt(source, offset);
  const line = source.slice(start, end);
  if (!TAG_RE.test(line)) return null;
  return source.slice(0, start) + line.replace(TAG_RE, "") + source.slice(end);
}
