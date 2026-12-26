// Runs every diagnostic rule over one script. Rules live in ./rules and are independent of each other.

import type { Diagnostic } from "./diagnostics.ts";
import { attributeListRule } from "./rules/attribute-lists.ts";
import { wrongAttributeRule } from "./rules/wrong-attributes.ts";
import { bmqlSchemaRule } from "./rules/bmql.ts";
import { bmqlResultsetRule } from "./rules/bmql-resultset.ts";
import { functionRule } from "./rules/functions.ts";
import { attributeTypeRule } from "./rules/attribute-type.ts";
import { scriptTypeReturnRule } from "./rules/script-type.ts";
import { libraryRule, missingReturnRule } from "./rules/libraries.ts";
import { collectedDebugTextRule, complexityRule, printStatementRule, stringConcatAppendRule, stringConcatInLoopRule, unreachableCodeRule } from "./rules/standards.ts";
import { jsonArrayLoopRule } from "./rules/json-array-loops.ts";
import { libraryLayoutRule } from "./rules/layout.ts";
import { metadataRule, syntaxRule } from "./rules/syntax.ts";
import { returnStringRule } from "./rules/return-strings.ts";
import { undefinedVariableRule, unusedVariableRule } from "./rules/variables.ts";
import { duplicateDeclarationRule } from "./rules/duplicate-declaration.ts";
import { PROCESS_NOT_SELECTED_MESSAGE } from "./selected-processes.ts";
import { createScriptContext } from "./script-context.ts";
import { isSyntaxOnly } from "./script-types.ts";
import { applySuppressions } from "./suppressions.ts";
import { isAllCodePath } from "./all-code.ts";
import type { ScriptContext, ScriptContextInput } from "./script-context.ts";

type Rule = (ctx: ScriptContext) => Diagnostic[];

const RULES: readonly Rule[] = [
  syntaxRule,
  metadataRule,
  libraryLayoutRule,
  functionRule,
  undefinedVariableRule,
  attributeListRule,
  wrongAttributeRule,
  unusedVariableRule,
  duplicateDeclarationRule,
  returnStringRule,
  libraryRule,
  missingReturnRule,
  scriptTypeReturnRule,
  attributeTypeRule,
  unreachableCodeRule,
  printStatementRule,
  collectedDebugTextRule,
  jsonArrayLoopRule,
  stringConcatInLoopRule,
  stringConcatAppendRule,
  complexityRule,
  bmqlSchemaRule,
  bmqlResultsetRule,
];

/** What every rule finds, before comments, rule settings and Left-out files hide anything. */
export function allFindings(ctx: ScriptContext): Diagnostic[] {
  return RULES.flatMap((rule) => rule(ctx));
}

export function diagnose(input: ScriptContextInput): Diagnostic[] {
  // The code runs on the server and cannot be edited, so nothing in it is a problem for the user.
  if (isAllCodePath(input.path)) return [];
  // The only message for such a script; rule settings cannot turn it off, because no other check runs.
  if (input.index.isUnselected(input.path)) return [{ code: "process-not-selected", severity: "warning", message: PROCESS_NOT_SELECTED_MESSAGE, start: 0, end: Math.min(1, input.index.text(input.path)?.length ?? 0) }];
  const ctx = createScriptContext(input);
  if (ctx === undefined) return [];
  // What a script of an unknown type may read and must return is not known, so it is checked like a Left-out file.
  const leftOut = ctx.index.isLeftOut(ctx.path) || isSyntaxOnly(ctx.index.scriptTypeOf(ctx.path));
  const raw = leftOut ? syntaxRule(ctx) : allFindings(ctx);
  const reported = applySuppressions(raw, ctx.source, ctx.parsed.comments, ctx.index.ruleSettings(ctx.path));
  // The comments of a Left-out file (`//VERIFY_VARIABLE`, unknown rules in `//bml-ignore`) report nothing either.
  return (leftOut ? reported.filter((d) => d.code === "syntax") : reported).sort((a, b) => a.start - b.start || a.end - b.end);
}
