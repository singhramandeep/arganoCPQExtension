// The Ignored warnings and Unverified variables of one Environment, for the page of "BML: Show Skipped Checks".
// The rows hold customer code: they go to that page only, never to a file, a log or an AI tool.

import type { Catalog } from "./catalog.ts";
import { allFindings } from "./diagnostics-engine.ts";
import { DIAGNOSTIC_CODES } from "./diagnostics.ts";
import { linesNotJudged, TABLE_RULES } from "./lines-not-judged.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import type { DiagnosticOptions } from "./options.ts";
import { normalizePath } from "./pathing.ts";
import { checkScope } from "./rules/variables.ts";
import { createScriptContext } from "./script-context.ts";
import type { ScriptContext } from "./script-context.ts";
import { readDirectives, unverifiedNames } from "./suppressions.ts";
import type { WorkspaceIndex } from "./workspace-index.ts";

/** The language server answers this request with `SkippedChecks`: it has the unsaved text of open editors. */
export const SKIPPED_CHECKS_REQUEST = "argano/skippedChecks";

export interface SkippedChecksParams {
  /** The folder of the environment. */
  folder: string;
}

interface SkippedRow {
  /** Relative to the folder of the environment, with `/` between folders. */
  path: string;
  /** Counted from 1. */
  line: number;
  /** The text of the line, without the spaces around it. */
  text: string;
  isLeftOut: boolean;
}

export interface IgnoredWarning extends SkippedRow {
  rule: string;
  /** `not-needed`: the rule reports nothing on this line without the comment. Null also when that cannot be judged. */
  mark: "not-needed" | "unknown-rule" | null;
}

export interface UnverifiedVariable extends SkippedRow {
  /** Empty when no name on the line is unknown any more. */
  names: string[];
}

export interface SkippedChecks {
  /** The ones that are no longer needed come first. */
  ignoredWarnings: IgnoredWarning[];
  unverifiedVariables: UnverifiedVariable[];
}

export interface SkippedChecksInput extends SkippedChecksParams {
  index: WorkspaceIndex;
  catalog: Catalog;
  options: DiagnosticOptions;
}

/** Saves parsing the many scripts that have neither comment. The comments themselves are read by `readDirectives`. */
const MAY_SKIP = /bml-ignore|VERIFY_VARIABLE/;

const ATTRIBUTE_RULES = ["undefined-attribute", "misplaced-attribute", "missing-transaction-prefix", "return-string-scope"];
const META_RULES = ["undeclared-library", "missing-return", "misplaced-attribute"];

/**
 * Rules that are turned off, or that lack what they need for the whole script. When one of them reports nothing, that says
 * nothing about the code. What a rule lacks only on some lines is in `linesNotJudged`.
 */
function rulesNotJudged(ctx: ScriptContext): ReadonlySet<string> {
  const { options, index, path, kind, meta } = ctx;
  const { standards } = options;
  const settings = index.ruleSettings(path);
  const groups: readonly (readonly [notJudged: boolean, rules: readonly string[]])[] = [
    [true, Object.keys(settings).filter((rule) => settings[rule] === "off")],
    // The parser skips code around a syntax error.
    [index.isLeftOut(path) || ctx.parsed.diagnostics.some((d) => d.code === "syntax"), DIAGNOSTIC_CODES],
    [!options.undocumentedSyntax, ["undocumented-syntax"]],
    [!standards.unusedVariable, ["unused-variable"]],
    [!standards.unreachableCode, ["unreachable-code"]],
    [!standards.deprecatedFunction, ["deprecated-function"]],
    [!standards.duplicateDeclaration, ["duplicate-declaration"]],
    [checkScope(ctx) === null, ["undefined-variable", "undefined-attribute"]],
    [!options.bmqlSchema || index.dataTables(path).length === 0, TABLE_RULES],
    [kind === "commerce" && index.knownAttributes(path) === undefined, ATTRIBUTE_RULES],
    // Only a fetched attribute can be marked as wrong.
    [index.commerceAttributes(path).length === 0, ["wrong-attribute"]],
    [kind !== null && meta === null, META_RULES],
    [meta?.returnType === "", ["missing-return"]],
  ];
  return new Set(groups.flatMap(([notJudged, rules]) => (notJudged ? rules : [])));
}

function rowsOf(ctx: ScriptContext, folder: string): SkippedChecks {
  const lineStarts = buildLineStarts(ctx.source);
  const { ignored, verify } = readDirectives(ctx.parsed.comments, lineStarts);
  if (ignored.size === 0 && verify.size === 0) return { ignoredWarnings: [], unverifiedVariables: [] };
  // The Pre-Publish Check reports prints also when the editor does not.
  const findings = allFindings({ ...ctx, options: { ...ctx.options, standards: { ...ctx.options.standards, printStatement: true } } });
  const reported = new Set(findings.map((d) => `${lineOf(lineStarts, d.start)} ${d.code}`));
  const names = unverifiedNames(findings, lineStarts, verify);
  const notJudged = rulesNotJudged(ctx);
  const notJudgedLines = linesNotJudged(ctx, lineStarts);
  const isLeftOut = ctx.index.isLeftOut(ctx.path);
  const rowAt = (line: number): SkippedRow => ({
    path: ctx.path.slice(folder.length + 1),
    line: line + 1,
    text: ctx.source.slice(lineStarts[line], lineStarts[line + 1] ?? ctx.source.length).trim(),
    isLeftOut,
  });
  const markOf = (line: number, rule: string): IgnoredWarning["mark"] => {
    if (!DIAGNOSTIC_CODES.includes(rule)) return "unknown-rule";
    const place = `${line} ${rule}`;
    return notJudged.has(rule) || notJudgedLines.has(place) || reported.has(place) ? null : "not-needed";
  };
  return {
    ignoredWarnings: [...ignored].flatMap(([line, rules]) => [...rules].map((rule) => ({ ...rowAt(line), rule, mark: markOf(line, rule) }))),
    unverifiedVariables: [...verify.keys()].map((line) => ({ ...rowAt(line), names: names.get(line) ?? [] })),
  };
}

export function skippedChecks({ folder: rawFolder, index, catalog, options }: SkippedChecksInput): SkippedChecks {
  const folder = normalizePath(rawFolder);
  const perScript = index
    .documentPathsBelow(folder)
    .sort((a, b) => a.localeCompare(b))
    .filter((path) => MAY_SKIP.test(index.text(path) ?? ""))
    .flatMap((path) => createScriptContext({ path, index, catalog, options }) ?? [])
    .map((ctx) => rowsOf(ctx, folder));
  const ignored = perScript.flatMap((s) => s.ignoredWarnings);
  return {
    ignoredWarnings: [...ignored.filter((w) => w.mark === "not-needed"), ...ignored.filter((w) => w.mark !== "not-needed")],
    unverifiedVariables: perScript.flatMap((s) => s.unverifiedVariables),
  };
}
