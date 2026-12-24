// Everything the language features need to know about one open script, gathered once.

import type { Program } from "./ast.ts";
import type { Catalog } from "./catalog.ts";
import { metaFromHeader } from "./meta.ts";
import type { MetaParameter, ScriptMeta } from "./meta.ts";
import type { DiagnosticOptions } from "./options.ts";
import type { ParseResult } from "./parser.ts";
import type { ScriptKind } from "./pathing.ts";
import type { ScriptEntry, WorkspaceIndex } from "./workspace-index.ts";

export interface ScriptContext {
  path: string;
  source: string;
  parsed: ParseResult;
  program: Program;
  index: WorkspaceIndex;
  catalog: Catalog;
  options: DiagnosticOptions;
  /** Present when the file sits in the pull-tool library layout. */
  entry: ScriptEntry | undefined;
  kind: ScriptKind | null;
  meta: ScriptMeta | null;
  /** Declared parameters (meta file, else the generated header); null when neither is available. */
  parameters: MetaParameter[] | null;
  /** Declared parameter names (meta file, else the generated header); null when neither is available. */
  parameterNames: string[] | null;
}

export interface ScriptContextInput {
  path: string;
  index: WorkspaceIndex;
  catalog: Catalog;
  options: DiagnosticOptions;
}

function declaredParameters(meta: ScriptMeta | null, source: string): MetaParameter[] | null {
  if (meta !== null) return meta.parameters;
  const header = metaFromHeader(source);
  return header.variableName === undefined ? null : (header.parameters ?? []);
}

export function createScriptContext(input: ScriptContextInput): ScriptContext | undefined {
  const parsed = input.index.parseOf(input.path);
  const source = input.index.text(input.path);
  if (parsed === undefined || source === undefined) return undefined;
  const entry = input.index.entry(input.path);
  const meta = entry?.meta ?? null;
  const parameters = declaredParameters(meta, source);
  return {
    ...input,
    source,
    parsed,
    program: parsed.program,
    entry,
    kind: entry?.location.kind ?? null,
    meta,
    parameters,
    parameterNames: parameters?.map((p) => p.name) ?? null,
  };
}
