export type Severity = "error" | "warning" | "information" | "hint";

/** Every diagnostic code; the names `//bml-ignore` and `.bmlrules.json` accept. */
export const DIAGNOSTIC_CODES: readonly string[] = [
  "syntax",
  "undocumented-syntax",
  "invalid-metadata",
  "missing-metadata",
  "not-library-script",
  "process-not-selected",
  "unknown-function",
  "wrong-arg-count",
  "deprecated-function",
  "undefined-variable",
  "undefined-attribute",
  "unused-variable",
  "duplicate-declaration",
  "misplaced-attribute",
  "wrong-attribute",
  "missing-transaction-prefix",
  "unresolved-library",
  "undeclared-library",
  "library-arg-count",
  "missing-return",
  "script-type-return",
  "attribute-type",
  "unreachable-code",
  "print-statement",
  "debug-text-collected",
  "json-array-loop",
  "string-concat-in-loop",
  "string-concat-append",
  "high-complexity",
  "deep-nesting",
  "large-script",
  "bmql-in-loop",
  "unknown-data-table",
  "unknown-data-table-column",
  "unindexed-where-column",
  "bmql-get-unselected-column",
  "bmql-duplicate-column",
  "bmql-unused-select-column",
  "verify-variable",
  "unknown-ignore-rule",
  "return-string-scope",
  "return-string-overwritten",
];

/** A problem found in a source text. Offsets are into the original text; `code` identifies the rule. */
export interface Diagnostic {
  code: string;
  severity: Severity;
  message: string;
  start: number;
  end: number;
  /** Rule-specific payload for quick fixes (e.g. the missing library name). */
  data?: Record<string, string>;
  /** Marks code that is unused or deprecated so editors can grey it out / strike it through. */
  tag?: "unnecessary" | "deprecated";
}
