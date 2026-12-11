// Document symbols (Outline & breadcrumbs): parameters, first-assigned variables, and library calls.

import { libraryCalls, walk } from "../analysis.ts";
import type { ScriptContext } from "../script-context.ts";

export interface BmlDocumentSymbol {
  name: string;
  detail: string;
  kind: "parameter" | "variable" | "call";
  start: number;
  end: number;
}

export function documentSymbolsOf(ctx: ScriptContext): BmlDocumentSymbol[] {
  const symbols: BmlDocumentSymbol[] = [];
  const seenVars = new Set<string>();

  for (const param of ctx.meta?.parameters ?? []) {
    seenVars.add(param.name);
    symbols.push({
      name: param.name,
      detail: `parameter (${param.type})`,
      kind: "parameter",
      start: 0,
      end: 0,
    });
  }

  walk(ctx.program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && !seenVars.has(node.target.name)) {
      seenVars.add(node.target.name);
      symbols.push({
        name: node.target.name,
        detail: "variable",
        kind: "variable",
        start: node.target.start,
        end: node.target.end,
      });
    }
  });

  for (const call of libraryCalls(ctx.program)) {
    symbols.push({
      name: `${call.kind}.${call.name}`,
      detail: `${call.kind} library call`,
      kind: "call",
      start: call.start,
      end: call.end,
    });
  }

  return symbols;
}
