// Same-line `//bml-ignore` and `//VERIFY_VARIABLE` comments and `.bmlrules.json` settings, applied after the rules run.

import { DIAGNOSTIC_CODES } from "./diagnostics.ts";
import type { Diagnostic, Severity } from "./diagnostics.ts";
import type { Comment } from "./lexer.ts";
import { buildLineStarts, lineOf } from "./lines.ts";

export type RuleSetting = "off" | Severity;
export type RuleSettings = Readonly<Record<string, RuleSetting>>;

export const RULES_FILE = ".bmlrules.json";

const SETTINGS = new Set<string>(["off", "error", "warning", "information", "hint"]);
const IGNORE_RE = /^\/\/\s*bml-ignore\s+(.+)$/;
const VERIFY_RE = /^\/\/\s*VERIFY_VARIABLE\b/;
const VERIFIABLE = new Set(["undefined-variable", "undefined-attribute"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface RulesFile {
  rules: RuleSettings;
  /** The Left-out files, for `isLeftOut`. */
  leftOut: readonly string[];
}

/**
 * Reads `{ "rules": { "<code>": "off" | "<severity>" }, "leftOut": ["<path>"] }`, where either part may be missing;
 * null when the file is not valid JSON of that shape.
 */
export function parseRulesFile(text: string): RulesFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || (parsed.rules === undefined && parsed.leftOut === undefined)) return null;
  const { rules = {}, leftOut = [] } = parsed;
  if (!isRecord(rules) || !Array.isArray(leftOut)) return null;
  return {
    rules: Object.fromEntries(Object.entries(rules).filter(([, v]) => typeof v === "string" && SETTINGS.has(v))) as RuleSettings,
    leftOut: leftOut.filter((entry) => typeof entry === "string"),
  };
}

/** Later settings win, so pass them from the outermost folder to the innermost. */
export function mergeRuleSettings(list: readonly RuleSettings[]): RuleSettings {
  return Object.assign({}, ...list) as RuleSettings;
}

interface LineDirectives {
  ignored: Map<number, Set<string>>;
  verify: Map<number, Comment>;
  unknown: Diagnostic[];
}

/** The rule codes a `//bml-ignore` comment lists (commas or spaces between them); null when the comment is not one. */
export function ignoredCodesOf(commentText: string): string[] | null {
  const ignore = IGNORE_RE.exec(commentText);
  return ignore === null ? null : ignore[1].split(/[\s,]+/).filter((c) => c !== "");
}

function readDirectives(comments: readonly Comment[], lineStarts: readonly number[]): LineDirectives {
  const directives: LineDirectives = { ignored: new Map(), verify: new Map(), unknown: [] };
  for (const comment of comments) {
    if (comment.block) continue;
    const line = lineOf(lineStarts, comment.start);
    if (VERIFY_RE.test(comment.text)) directives.verify.set(line, comment);
    const codes = ignoredCodesOf(comment.text);
    if (codes === null) continue;
    directives.ignored.set(line, new Set(codes));
    for (const code of codes.filter((c) => !DIAGNOSTIC_CODES.includes(c))) {
      directives.unknown.push({ code: "unknown-ignore-rule", severity: "warning", message: `Unknown rule '${code}' in //bml-ignore`, start: comment.start, end: comment.end });
    }
  }
  return directives;
}

function verifyDiagnostic(comment: Comment, lineStart: number, names: string[]): Diagnostic {
  const what = names.length > 0 ? names.map((n) => `'${n}'`).join(", ") : "Variable";
  return {
    code: "verify-variable",
    severity: "information",
    message: `${what} needs verification (//VERIFY_VARIABLE)`,
    start: lineStart,
    end: comment.end,
    tag: "unnecessary",
    data: { start: String(comment.start), end: String(comment.end) },
  };
}

/** Applies `//VERIFY_VARIABLE`, `//bml-ignore` and rule settings to the diagnostics of one script. */
export function applySuppressions(diagnostics: readonly Diagnostic[], source: string, comments: readonly Comment[], rules: RuleSettings): Diagnostic[] {
  const lineStarts = buildLineStarts(source);
  const { ignored, verify, unknown } = readDirectives(comments, lineStarts);
  const verifiedNames = new Map<number, string[]>([...verify.keys()].map((line) => [line, []]));
  const kept: Diagnostic[] = [];
  for (const d of diagnostics) {
    const line = lineOf(lineStarts, d.start);
    if (VERIFIABLE.has(d.code) && verifiedNames.has(line)) verifiedNames.get(line)?.push(d.data?.name ?? "");
    else if (!(ignored.get(line)?.has(d.code) ?? false)) kept.push(d);
  }
  for (const [line, comment] of verify) kept.push(verifyDiagnostic(comment, lineStarts[line], verifiedNames.get(line)?.filter((n) => n !== "") ?? []));
  return [...kept, ...unknown].flatMap((d) => {
    const setting = rules[d.code];
    if (setting === "off") return [];
    return setting === undefined ? [d] : [{ ...d, severity: setting }];
  });
}
