// Reserved words of BML (case-insensitive).

export const KEYWORDS: readonly string[] = ["if", "elif", "else", "for", "in", "return", "break", "continue", "and", "or", "not", "print"];

export const LITERALS: readonly string[] = ["true", "false", "null"];

const RESERVED = new Set([...KEYWORDS, ...LITERALS]);

/** One-line descriptions shown when hovering a keyword. */
export const KEYWORD_DESCRIPTIONS: ReadonlyMap<string, string> = new Map([
  ["if", "Runs the block that follows when the condition is true."],
  ["elif", "Checks another condition when the earlier `if` or `elif` condition was false."],
  ["else", "Runs the block that follows when no earlier `if` or `elif` condition was true."],
  ["for", "Loops over each item of a collection, binding it to the loop variable."],
  ["in", "Names the collection to loop over in a `for` statement."],
  ["return", "Exits the current script or function and returns a value."],
  ["break", "Leaves the innermost `for` or `while` loop."],
  ["continue", "Skips to the next pass of the innermost `for` or `while` loop."],
  ["and", "Logical AND: true only when both operands are true."],
  ["or", "Logical OR: true when either operand is true."],
  ["not", "Logical NOT: inverts a true or false value."],
  ["print", "Writes a value to the script's debug output."],
]);

export function isReserved(word: string): boolean {
  return RESERVED.has(word.toLowerCase());
}
