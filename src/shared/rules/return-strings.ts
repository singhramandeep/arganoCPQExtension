import type { Diagnostic } from "../diagnostics.ts";
import { attributeListOf, overwrittenReturnStringWrites, returnStringWrites } from "../return-strings.ts";
import type { ReturnStringScope, ReturnStringWrite } from "../return-strings.ts";
import type { ScriptContext } from "../script-context.ts";

/** Whether the Meta file or attributes.json declares `name` in the given scope. */
function declaredIn(ctx: ScriptContext, name: string, scope: ReturnStringScope): boolean {
  const metaList = scope === "header" ? ctx.meta?.mainDocAttributes : ctx.meta?.subDocAttributes;
  if (metaList?.includes(name)) return true;
  return ctx.index.lookupCommerceAttribute(ctx.path, name, attributeListOf(scope)) !== undefined;
}

function scopeDiagnostic(ctx: ScriptContext, write: ReturnStringWrite): Diagnostic | null {
  const other: ReturnStringScope = write.scope === "header" ? "line" : "header";
  if (declaredIn(ctx, write.name, write.scope) || !declaredIn(ctx, write.name, other)) return null;
  const message =
    write.scope === "header"
      ? `'${write.name}' is a line attribute: set it in a line return string (for example l._document_number with "~${write.name}~"), not with 1~`
      : `'${write.name}' is a header attribute: set it with 1~, not with a line document number`;
  return { code: "return-string-scope", severity: "warning", message, start: write.start, end: write.end, data: { name: write.name } };
}

function unknownDiagnostic(ctx: ScriptContext, write: ReturnStringWrite): Diagnostic | null {
  if (ctx.index.commerceAttributes(ctx.path).length === 0) return null;
  if (declaredIn(ctx, write.name, "header") || declaredIn(ctx, write.name, "line")) return null;
  const message = `'${write.name}' is not in attributes.json or this script's attribute lists (possible typo)`;
  return { code: "return-string-unknown", severity: "warning", message, start: write.start, end: write.end, data: { name: write.name } };
}

function overwrittenDiagnostic(write: ReturnStringWrite): Diagnostic {
  const message = `'${write.name}' is set again later in the same flow; only the last set takes effect, so this value is lost`;
  return { code: "return-string-overwritten", severity: "warning", message, start: write.start, end: write.end, data: { name: write.name } };
}

/** Return-string writes that go to the wrong scope, name no known attribute, or are overwritten in the same flow. Warnings only. */
export function returnStringRule(ctx: ScriptContext): Diagnostic[] {
  if (ctx.kind !== "commerce") return [];
  const diagnostics: Diagnostic[] = [];
  for (const write of returnStringWrites(ctx.program)) {
    for (const diagnostic of [scopeDiagnostic(ctx, write), unknownDiagnostic(ctx, write)]) {
      if (diagnostic !== null) diagnostics.push(diagnostic);
    }
  }
  for (const write of overwrittenReturnStringWrites(ctx.program)) diagnostics.push(overwrittenDiagnostic(write));
  return diagnostics;
}
