import { assignedNames, readIdentifiers } from "../analysis.ts";
import { ATTRIBUTE_LISTS, correctPlacement } from "../attribute-lists.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { attributeReads } from "../meta-actions.ts";
import type { ScriptContext } from "../script-context.ts";

/** Where `name` first appears in the code, or the start of the file when only the Meta file has it. */
export function firstUse(ctx: ScriptContext, name: string): { start: number; end: number } {
  const token = ctx.parsed.tokens.find((t) => t.kind === "ident" && t.text === name);
  return token === undefined ? { start: 0, end: Math.min(1, ctx.source.length) } : { start: token.start, end: token.end };
}

/** Header attributes read by their attributes.json name, without the main document prefix that BML needs. */
function missingPrefixDiagnostics(ctx: ScriptContext, headerNames: ReadonlyMap<string, string>): Diagnostic[] {
  const local = assignedNames(ctx.program);
  const parameters = new Set(ctx.parameterNames ?? []);
  return readIdentifiers(ctx.program).flatMap((id): Diagnostic[] => {
    const bmlName = headerNames.get(id.name);
    if (bmlName === undefined || local.has(id.name) || parameters.has(id.name)) return [];
    const message = `'${id.name}' is the attributes.json name of a header attribute; BML reads it as '${bmlName}'`;
    return [{ code: "missing-transaction-prefix", severity: "warning", message, start: id.start, end: id.end, data: { name: id.name, bmlName } }];
  });
}

/** Attributes the Meta file lists in the wrong list or under the wrong name; the CPQ server rejects both. */
export function attributeListRule(ctx: ScriptContext): Diagnostic[] {
  if (ctx.kind !== "commerce") return [];
  const known = ctx.index.knownAttributes(ctx.path);
  const diagnostics = known?.headerNames === undefined ? [] : missingPrefixDiagnostics(ctx, known.headerNames);
  if (ctx.meta === null) return diagnostics;
  const { onLine } = attributeReads(ctx.program, ctx.meta.parameters);
  for (const list of ATTRIBUTE_LISTS) {
    for (const name of ctx.meta[list] ?? []) {
      const right = correctPlacement(name, list, known, onLine.has(name));
      if (right.name === name && right.list === list) continue;
      const message =
        right.name === name
          ? `'${name}' is listed in ${list} but belongs in ${right.list}; the CPQ server rejects it there`
          : `'${name}' in ${list} must be listed as '${right.name}' in ${right.list}: that is its name in BML`;
      diagnostics.push({ code: "misplaced-attribute", severity: "warning", message, ...firstUse(ctx, name), data: { name, list, rightName: right.name, rightList: right.list } });
    }
  }
  return diagnostics;
}
