// Reserved words of BML (case-insensitive).

export const KEYWORDS: readonly string[] = ["if", "elif", "else", "for", "in", "return", "break", "continue", "and", "or", "not", "print"];

export const LITERALS: readonly string[] = ["true", "false", "null"];

const RESERVED = new Set([...KEYWORDS, ...LITERALS]);

export function isReserved(word: string): boolean {
  return RESERVED.has(word.toLowerCase());
}
