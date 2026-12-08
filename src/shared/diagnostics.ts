export type Severity = "error" | "warning" | "information" | "hint";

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
