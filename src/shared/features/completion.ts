import { assignedNames } from "../analysis.ts";
import { KEYWORDS, LITERALS } from "../keywords.ts";
import { attributeMarkdown, functionMarkdown, libraryMarkdown } from "./docs.ts";
import type { ScriptKind } from "../pathing.ts";
import type { ScriptContext } from "../script-context.ts";

export type CompletionKind = "function" | "variable" | "keyword" | "library" | "constant";

export interface CompletionEntry {
  label: string;
  kind: CompletionKind;
  detail?: string;
  /** Markdown. */
  documentation?: string;
  /** Snippet syntax (`${1:name}`) when set. */
  insertText?: string;
}

const LIBRARY_PREFIX = /\b(util|commerce)\s*\.\s*[A-Za-z0-9_]*$/i;

function insideStringOrComment(ctx: ScriptContext, offset: number): boolean {
  const inComment = ctx.parsed.comments.some((c) => c.start < offset && (c.block ? offset < c.end : offset <= c.end));
  const inString = ctx.parsed.tokens.some((t) => {
    const terminated = t.text.length > 1 && t.text.endsWith('"');
    return t.kind === "string" && t.start < offset && (terminated ? offset < t.end : offset <= t.end);
  });
  return inComment || inString;
}

function snippet(name: string, parameters: readonly string[]): string {
  if (parameters.length === 0) return `${name}()`;
  return `${name}(${parameters.map((p, i) => `\${${i + 1}:${p.replace(/[}$\\]/g, "")}}`).join(", ")})`;
}

function libraryEntries(ctx: ScriptContext, kind: ScriptKind): CompletionEntry[] {
  const root = ctx.index.rootOf(ctx.path);
  const process = ctx.entry?.location.process ?? null;
  return ctx.index
    .entries(root)
    .filter((e) => e.location.kind === kind && (kind === "util" || process === null || e.location.process === process))
    .filter((e) => e.codePath !== ctx.entry?.codePath)
    .map((e) => ({
      label: e.location.varName,
      kind: "library" as const,
      detail: e.meta === null ? kind : `${kind} script: ${e.meta.name}`,
      documentation: libraryMarkdown(e),
      insertText: snippet(e.location.varName, e.meta?.parameters.map((p) => p.name) ?? []),
    }));
}

function builtinEntries(ctx: ScriptContext): CompletionEntry[] {
  return ctx.catalog.functions().map((fn) => ({
    label: fn.name,
    kind: "function" as const,
    detail: fn.signatures[0]?.label ?? fn.category,
    documentation: functionMarkdown(fn),
    insertText: snippet(fn.name, fn.signatures[0]?.parameters ?? []),
  }));
}

function variableEntries(ctx: ScriptContext): CompletionEntry[] {
  const types = new Map((ctx.meta?.parameters ?? []).map((p) => [p.name, p.type]));
  const names = new Set([...(ctx.parameterNames ?? []), ...assignedNames(ctx.program)]);
  return [...names].map((name) => ({ label: name, kind: "variable" as const, detail: types.has(name) ? `parameter ${types.get(name)}` : "variable" }));
}

function commerceAttributeEntries(ctx: ScriptContext, existingNames: ReadonlySet<string>): CompletionEntry[] {
  if (ctx.kind !== "commerce") return [];
  return ctx.index
    .commerceAttributes(ctx.path)
    .filter((e) => !existingNames.has(e.attribute.variableName))
    .map((e) => {
      const scopeLabel = e.scope === "mainDocAttributes" ? "Header" : "Line";
      const typeLabel = e.attribute.type ?? "attribute";
      const labelSuffix = e.attribute.label !== "" ? ` — ${e.attribute.label}` : "";
      return {
        label: e.attribute.variableName,
        kind: "variable" as const,
        detail: `${scopeLabel} (${typeLabel})${labelSuffix}`,
        documentation: attributeMarkdown(e),
      };
    });
}

export function completionsAt(ctx: ScriptContext, offset: number): CompletionEntry[] {
  if (insideStringOrComment(ctx, offset)) return [];
  const before = ctx.source.slice(0, offset);
  const prefix = LIBRARY_PREFIX.exec(before);
  if (prefix !== null) return libraryEntries(ctx, prefix[1].toLowerCase() as ScriptKind);
  if (/\.\s*[A-Za-z0-9_]*$/.test(before) && !/\d\.\d*$/.test(before)) return [];
  const variables = variableEntries(ctx);
  const existingNames = new Set(variables.map((v) => v.label));
  return [
    ...KEYWORDS.map((label) => ({ label, kind: "keyword" as const })),
    ...LITERALS.map((label) => ({ label, kind: "constant" as const })),
    { label: "util", kind: "library" as const, detail: "Call a util library script" },
    { label: "commerce", kind: "library" as const, detail: "Call a commerce library script" },
    ...builtinEntries(ctx),
    ...variables,
    ...commerceAttributeEntries(ctx, existingNames),
  ];
}
