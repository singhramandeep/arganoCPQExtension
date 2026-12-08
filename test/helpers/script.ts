// Builds an indexed script context from source text containing a `|` cursor marker.

import { readFileSync } from "node:fs";
import { createCatalog } from "../../src/shared/catalog.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import type { DiagnosticOptions } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import type { ScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const raw = JSON.parse(readFileSync(new URL("../../resources/catalog.json", import.meta.url), "utf8")) as RawCatalog;
const observed = JSON.parse(readFileSync(new URL("../../resources/arity-observed.json", import.meta.url), "utf8"));
export const catalog = createCatalog(raw, observed);

export const ROOT = "/ws/acme/dev";
export const utilPath = (n: string): string => `${ROOT}/developerTools/bmlLibrary/${n}/${n}.bml`;
export const commercePath = (n: string, process = "proc"): string =>
  `${ROOT}/commerceAndDocuments/processDefinition/${process}/transaction/libraries/${n}/${n}.bml`;

export function metaJson(name: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ name, variableName: name, description: "", libraryFunctions: [], returnType: "String", parameters: [], ...extra });
}

export interface TestScript {
  path: string;
  code: string;
  meta?: string;
}

export function buildIndex(scripts: TestScript[]): WorkspaceIndex {
  const index = new WorkspaceIndex();
  for (const s of scripts) {
    index.upsertFile(s.path, s.code);
    if (s.meta !== undefined) index.upsertFile(s.path.replace(/\.bml$/, "-meta.json"), s.meta);
  }
  return index;
}

/** `code` may contain one `|` marking the cursor; it is removed from the text. */
export function at(target: TestScript, others: TestScript[] = [], options: DiagnosticOptions = DEFAULT_OPTIONS): { ctx: ScriptContext; offset: number; index: WorkspaceIndex } {
  const offset = Math.max(0, target.code.indexOf("|"));
  const clean = { ...target, code: target.code.replace("|", "") };
  const index = buildIndex([clean, ...others]);
  const ctx = createScriptContext({ path: clean.path, index, catalog, options });
  if (ctx === undefined) throw new Error("script context could not be created");
  return { ctx, offset, index };
}
