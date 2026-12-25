// Runs every diagnostic rule over one script. Rules live in ./rules and are independent of each other.

import type { Diagnostic } from "./diagnostics.ts";
import { attributeListRule } from "./rules/attribute-lists.ts";
import { wrongAttributeRule } from "./rules/wrong-attributes.ts";
import { bmqlSchemaRule } from "./rules/bmql.ts";
import { bmqlResultsetRule } from "./rules/bmql-resultset.ts";
import { functionRule } from "./rules/functions.ts";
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
import { applySuppressions } from "./suppressions.ts";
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

export function diagnose(input: ScriptContextInput): Diagnostic[] {
  // The only message for such a script; rule settings cannot turn it off, because no other check runs.
  if (input.index.isUnselected(input.path)) return [{ code: "process-not-selected", severity: "warning", message: PROCESS_NOT_SELECTED_MESSAGE, start: 0, end: Math.min(1, input.index.text(input.path)?.length ?? 0) }];
  const ctx = createScriptContext(input);
  if (ctx === undefined) return [];
  const raw = RULES.flatMap((rule) => rule(ctx));
  return applySuppressions(raw, ctx.source, ctx.parsed.comments, ctx.index.ruleSettings(ctx.path)).sort((a, b) => a.start - b.start || a.end - b.end);
}
