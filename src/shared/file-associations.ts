// `files.associations` entries that would stop `.bml` files from opening as BML.

/** Keys of `files.associations` that map `.bml` files to a language other than `bml`. */
export function bmlAssociationConflicts(associations: unknown): string[] {
  if (typeof associations !== "object" || associations === null) return [];
  return Object.entries(associations as Record<string, unknown>)
    .filter(([pattern, language]) => /\.bml$/i.test(pattern) && language !== "bml")
    .map(([pattern]) => pattern);
}
