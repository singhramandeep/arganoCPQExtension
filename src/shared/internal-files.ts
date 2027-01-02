// The files that the extension keeps for itself: hidden in the File Explorer, because users change them in the pages of the
// extension and AI must not read them. The same patterns are in `configurationDefaults` of package.json. Pure.

/** A test compares them with `files.exclude` in package.json. */
export const INTERNAL_FILES: readonly string[] = [
  "**/developerTools/bmlLibrary/**/*-meta.json",
  "**/commerceAndDocuments/**/*-meta.json",
  "**/open-workspace/**/*-cpq.json",
  "**/all-code",
  "**/all-code-index.json",
  "**/all-code-paths.txt",
  "**/.bmlenv.json",
  "**/metadata/script-reviews.json",
  "**/users-and-groups",
];

type Excluded = Readonly<Record<string, unknown>>;

export const areHidden = (effective: Excluded | undefined): boolean => INTERNAL_FILES.every((pattern) => effective?.[pattern] !== undefined && effective[pattern] !== false);

/** The value of the workspace setting that shows them, or hides them again. The user's own patterns stay; undefined when nothing is left. */
export function withInternalFiles(workspaceValue: Excluded | undefined, hidden: boolean): Record<string, unknown> | undefined {
  const own = Object.entries(workspaceValue ?? {}).filter(([pattern]) => !INTERNAL_FILES.includes(pattern));
  // Hidden is the default of the extension, so the workspace then needs no entry.
  const next = Object.fromEntries([...own, ...(hidden ? [] : INTERNAL_FILES.map((pattern) => [pattern, false] as const))]);
  return Object.keys(next).length === 0 ? undefined : next;
}
