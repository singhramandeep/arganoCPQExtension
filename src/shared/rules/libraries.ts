import { libraryCalls, walk } from "../analysis.ts";
import type { Diagnostic } from "../diagnostics.ts";
import type { ScriptContext } from "../script-context.ts";

/** `util.x(...)` / `commerce.x(...)` calls: resolution, declaration in the meta, and argument counts. */
export function libraryRule(ctx: ScriptContext): Diagnostic[] {
  if (ctx.entry === undefined) return [];
  const result: Diagnostic[] = [];
  for (const call of libraryCalls(ctx.program)) {
    const target = ctx.index.resolve(ctx.path, call.kind, call.name);
    const qualified = `${call.kind}.${call.name}`;
    if (target === undefined) {
      result.push({ code: "unresolved-library", severity: "error", message: `No ${call.kind} script named '${call.name}' in this environment`, start: call.nameStart, end: call.nameEnd, data: { library: qualified } });
      continue;
    }
    if (ctx.meta !== null && !ctx.meta.libraryFunctions.includes(qualified)) {
      result.push({ code: "undeclared-library", severity: "warning", message: `'${qualified}' is not listed in libraryFunctions of the metadata`, start: call.nameStart, end: call.nameEnd, data: { library: qualified } });
    }
    const declared = target.meta?.parameters.length;
    if (declared !== undefined && declared !== call.argCount) {
      result.push({ code: "library-arg-count", severity: "warning", message: `${qualified} declares ${declared} parameter${declared === 1 ? "" : "s"} but is called with ${call.argCount}`, start: call.start, end: call.end });
    }
  }
  return result;
}

/** A script whose metadata declares a return type should return a value somewhere. */
export function missingReturnRule(ctx: ScriptContext): Diagnostic[] {
  const { meta, source } = ctx;
  if (ctx.entry === undefined || meta === null || meta.returnType === "" || /^void$/i.test(meta.returnType)) return [];
  let returnsValue = false;
  walk(ctx.program, (node) => {
    if (node.kind === "Return" && node.value !== null) returnsValue = true;
  });
  if (returnsValue) return [];
  return [{ code: "missing-return", severity: "warning", message: `Metadata declares return type ${meta.returnType} but the script never returns a value`, start: 0, end: Math.min(1, source.length) }];
}
