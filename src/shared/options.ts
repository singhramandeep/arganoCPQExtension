// Settings (`argano.bml.*`) the language features depend on. Pure data so server and tests share it.

import type { Severity } from "./diagnostics.ts";

export interface StandardsOptions {
  unusedVariable: boolean;
  unreachableCode: boolean;
  deprecatedFunction: boolean;
  printStatement: boolean;
  duplicateDeclaration: boolean;
}

export interface DiagnosticOptions {
  /** Commerce scripts read quote attributes by name; flag names missing from the meta attribute lists. */
  commerceUndefinedAttributes: boolean;
  /** Validate static bmql("...") table and column names against metadata/dataTables.json when present. */
  bmqlSchema: boolean;
  /** Util scripts without a metadata file: report undefined variables, treating them as having no parameters. */
  undefinedVariablesWithoutMetadata: boolean;
  undocumentedSyntax: boolean;
  undocumentedSyntaxSeverity: Severity;
  standards: StandardsOptions;
}

export const DEFAULT_OPTIONS: DiagnosticOptions = {
  commerceUndefinedAttributes: true,
  bmqlSchema: true,
  undefinedVariablesWithoutMetadata: true,
  undocumentedSyntax: true,
  undocumentedSyntaxSeverity: "warning",
  standards: { unusedVariable: true, unreachableCode: true, deprecatedFunction: true, printStatement: true, duplicateDeclaration: true },
};

const SEVERITIES: readonly Severity[] = ["error", "warning", "information", "hint"];

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads the `argano.bml.diagnostics` configuration section, ignoring anything malformed. */
export function readDiagnosticOptions(raw: unknown): DiagnosticOptions {
  if (!isRecord(raw)) return DEFAULT_OPTIONS;
  const standards = isRecord(raw.standards) ? raw.standards : {};
  const severity = SEVERITIES.find((s) => s === raw.undocumentedSyntaxSeverity);
  const d = DEFAULT_OPTIONS;
  return {
    commerceUndefinedAttributes: bool(raw.commerceUndefinedAttributes, d.commerceUndefinedAttributes),
    bmqlSchema: bool(raw.bmqlSchema, d.bmqlSchema),
    undefinedVariablesWithoutMetadata: bool(raw.undefinedVariablesWithoutMetadata, d.undefinedVariablesWithoutMetadata),
    undocumentedSyntax: bool(raw.undocumentedSyntax, d.undocumentedSyntax),
    undocumentedSyntaxSeverity: severity ?? d.undocumentedSyntaxSeverity,
    standards: {
      unusedVariable: bool(standards.unusedVariable, d.standards.unusedVariable),
      unreachableCode: bool(standards.unreachableCode, d.standards.unreachableCode),
      deprecatedFunction: bool(standards.deprecatedFunction, d.standards.deprecatedFunction),
      printStatement: bool(standards.printStatement, d.standards.printStatement),
      duplicateDeclaration: bool(standards.duplicateDeclaration, d.standards.duplicateDeclaration),
    },
  };
}
