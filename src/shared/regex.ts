// Regex helpers shared by features that build patterns from user text, such as names read from JSON.

/** Escapes every regex metacharacter so the text matches itself literally. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
