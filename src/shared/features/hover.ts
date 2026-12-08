import { symbolAt } from "../symbols.ts";
import type { ScriptContext } from "../script-context.ts";
import { functionMarkdown, libraryMarkdown } from "./docs.ts";

export interface Hover {
  markdown: string;
  start: number;
  end: number;
}

function variableMarkdown(ctx: ScriptContext, name: string): string {
  const parameter = ctx.meta?.parameters.find((p) => p.name === name);
  if (parameter !== undefined) return `\`\`\`bml\n(parameter) ${name}: ${parameter.type}\n\`\`\``;
  if (name.startsWith("_")) return `\`\`\`bml\n(attribute) ${name}\n\`\`\`\n\nSystem or quote attribute provided by CPQ.`;
  return `\`\`\`bml\n(variable) ${name}\n\`\`\``;
}

export function hoverAt(ctx: ScriptContext, offset: number): Hover | null {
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
