import type { Diagnostic } from "../diagnostics.ts";
import type { ScriptContext } from "../script-context.ts";

/** Parser diagnostics, with the undocumented-syntax ones controlled by settings. */
export function syntaxRule(ctx: ScriptContext): Diagnostic[] {
  const { undocumentedSyntax, undocumentedSyntaxSeverity } = ctx.options;
  const result: Diagnostic[] = [];
  for (const d of ctx.parsed.diagnostics) {
    if (d.code !== "undocumented-syntax") result.push(d);
    else if (undocumentedSyntax) result.push({ ...d, severity: undocumentedSyntaxSeverity });
  }
  return result;
}

/** Hints about the metadata file of a script in the library layout. */
export function metadataRule(ctx: ScriptContext): Diagnostic[] {
  const { entry, meta, source } = ctx;
  if (entry === undefined || meta !== null) return [];
  const end = Math.min(1, source.length);
  if (entry.metaErrors.length > 0) {
    return [{ code: "invalid-metadata", severity: "warning", message: `Metadata file is invalid: ${entry.metaErrors[0]}`, start: 0, end }];
  }
  const message = "No metadata file for this script, so undefined-variable checks assume it has no parameters. Use the 'Generate metadata' quick fix.";
  return [{ code: "missing-metadata", severity: "information", message, start: 0, end }];
}
