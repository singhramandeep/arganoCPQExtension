// Local checks on a rewrite before the panel offers it: syntax errors block Apply, new problems are warned about. Pure.
// The CPQ server check is separate (and the only proof of a compile); this runs offline, on every rewrite.

import type { Catalog } from "./catalog.ts";
import { diagnose } from "./diagnostics-engine.ts";
import type { Diagnostic } from "./diagnostics.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import { detectCallsAndEffects } from "./library-directory.ts";
import type { DiagnosticOptions } from "./options.ts";
import { WorkspaceIndex } from "./workspace-index.ts";

export interface RewriteCheckInput {
  /** The script's real path, so layout rules see the same folder for both versions. */
  path: string;
  original: string;
  rewrite: string;
  meta: string | null;
  catalog: Catalog;
  options: DiagnosticOptions;
}

export interface RewriteCheck {
  /** Syntax errors: the rewrite cannot be applied. */
  errors: string[];
  /** Problems the original did not have, and calls it did not make. */
  warnings: string[];
}

function diagnoseText(input: RewriteCheckInput, code: string): { diagnostics: Diagnostic[]; lineStarts: number[] } {
  const index = new WorkspaceIndex();
  index.upsertFile(input.path, code);
  if (input.meta !== null) index.upsertFile(input.path.replace(/\.bml$/i, "-meta.json"), input.meta);
  return { diagnostics: diagnose({ path: input.path, index, catalog: input.catalog, options: input.options }), lineStarts: buildLineStarts(code) };
}

const keyOf = (d: Diagnostic): string => `${d.code}|${d.message}`;

function lineText(d: Diagnostic, lineStarts: readonly number[]): string {
  return `Line ${lineOf(lineStarts, d.start) + 1}: ${d.message}`;
}

/** Diagnostics of the rewrite that the original did not have; the same problem in both is not new. */
function newDiagnostics(original: readonly Diagnostic[], rewrite: readonly Diagnostic[]): Diagnostic[] {
  const before = new Map<string, number>();
  for (const d of original) before.set(keyOf(d), (before.get(keyOf(d)) ?? 0) + 1);
  return rewrite.filter((d) => {
    const left = before.get(keyOf(d)) ?? 0;
    if (left > 0) {
      before.set(keyOf(d), left - 1);
      return false;
    }
    return true;
  });
}

function newCalls(original: string, rewrite: string): string[] {
  const known = new Set(detectCallsAndEffects(original).calls.map((c) => `${c.kind}.${c.name}`));
  return detectCallsAndEffects(rewrite)
    .calls.map((c) => `${c.kind}.${c.name}`)
    .filter((name) => !known.has(name))
    .map((name) => `New call to ${name}: the original did not call it, so the meta file may need it listed.`);
}

export function checkRewrite(input: RewriteCheckInput): RewriteCheck {
  const before = diagnoseText(input, input.original);
  const after = diagnoseText(input, input.rewrite);
  const added = newDiagnostics(before.diagnostics, after.diagnostics);
  return {
    errors: after.diagnostics.filter((d) => d.code === "syntax").map((d) => lineText(d, after.lineStarts)),
    warnings: [...added.filter((d) => d.code !== "syntax").map((d) => lineText(d, after.lineStarts)), ...newCalls(input.original, input.rewrite)],
  };
}
