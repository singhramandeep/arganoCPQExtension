import { findBmqlStringCalls, parseBmqlQuery } from "../bmql.ts";
import { symbolAt } from "../symbols.ts";
import type { ScriptContext } from "../script-context.ts";
import { attributeMarkdown, dataTableColumnMarkdown, dataTableMarkdown, functionMarkdown, libraryMarkdown } from "./docs.ts";

export interface Hover {
  markdown: string;
  start: number;
  end: number;
}

function variableMarkdown(ctx: ScriptContext, name: string): string {
  const parameter = ctx.meta?.parameters.find((p) => p.name === name);
  if (parameter !== undefined) return `\`\`\`bml\n(parameter) ${name}: ${parameter.type}\n\`\`\``;
  const commerceAttr = ctx.index.lookupCommerceAttribute(ctx.path, name);
  if (commerceAttr !== undefined) {
    const declaredList = commerceAttr.scope === "mainDocAttributes" ? ctx.meta?.mainDocAttributes : ctx.meta?.subDocAttributes;
    const declaredInMeta = ctx.meta !== null ? (declaredList?.includes(name) ?? false) : undefined;
    return attributeMarkdown(commerceAttr, declaredInMeta);
  }
  if (name.startsWith("_")) return `\`\`\`bml\n(attribute) ${name}\n\`\`\`\n\nSystem or quote attribute provided by CPQ.`;
  return `\`\`\`bml\n(variable) ${name}\n\`\`\``;
}

function bmqlHoverAt(ctx: ScriptContext, offset: number): Hover | null {
  const call = findBmqlStringCalls(ctx.program, ctx.source).find((c) => offset >= c.contentStart && offset <= c.contentEnd);
  if (call === undefined) return null;
  const parsed = parseBmqlQuery(call.sql);
  if (parsed === null || parsed.table === null) return null;
  const rel = offset - call.contentStart;
  const table = ctx.index.lookupDataTable(ctx.path, parsed.table.name);
  if (table === undefined) return null;

  if (rel >= parsed.table.start && rel <= parsed.table.end) {
    return {
      markdown: dataTableMarkdown(table),
      start: call.contentStart + parsed.table.start,
      end: call.contentStart + parsed.table.end,
    };
  }
  const cols = [...parsed.selectColumns, ...parsed.whereColumns, ...parsed.orderByColumns];
  const hit = cols.find((c) => rel >= c.start && rel <= c.end);
  if (hit === undefined) return null;
  const col = ctx.index.lookupDataTableColumn(ctx.path, table.name, hit.name);
  if (col === undefined) return null;
  return {
    markdown: dataTableColumnMarkdown(table.name, col),
    start: call.contentStart + hit.start,
    end: call.contentStart + hit.end,
  };
}

export function hoverAt(ctx: ScriptContext, offset: number): Hover | null {
  const bmql = bmqlHoverAt(ctx, offset);
  if (bmql !== null) return bmql;
  const symbol = symbolAt(ctx.program, offset);
  if (symbol === null) return null;
  const range = { start: symbol.start, end: symbol.end };
  if (symbol.type === "builtin") {
    const fn = ctx.catalog.lookup(symbol.name);
    return fn === undefined ? null : { markdown: functionMarkdown(fn), ...range };
  }
  if (symbol.type === "library") {
    const target = ctx.index.resolve(ctx.path, symbol.kind, symbol.name);
    const markdown = target === undefined ? `${symbol.kind}.${symbol.name}: script not found in this environment` : libraryMarkdown(target);
    return { markdown, ...range };
  }
  return { markdown: variableMarkdown(ctx, symbol.name), ...range };
}
