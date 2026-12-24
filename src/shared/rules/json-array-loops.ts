// Diagnostic rule: `for item in items` where items is a JsonArray. CPQ rejects it; the array has to be read by index.

import type { Diagnostic } from "../diagnostics.ts";
import { convertJsonArrayLoop, findJsonArrayLoops, itemTypeOf } from "../json-array-loops.ts";
import type { ScriptContext } from "../script-context.ts";

export function jsonArrayLoopRule(ctx: ScriptContext): Diagnostic[] {
  return findJsonArrayLoops(ctx.program, ctx.parameters ?? []).map((loop) => {
    const list = loop.iterable.kind === "Identifier" ? loop.iterable.name : "items";
    // The Quick Fix is offered only where it can rewrite the loop.
    const fixable = convertJsonArrayLoop(ctx.source, loop.start) !== null;
    const itemType = itemTypeOf(loop);
    return {
      code: "json-array-loop",
      severity: "error",
      message: `BML cannot loop directly over a JSON array; use 'for i in range(jsonarraysize(${list}))' and read each item with jsonarrayget(${list}, i, "json")`,
      start: loop.iterable.start,
      end: loop.iterable.end,
      data: { ...(fixable ? { start: String(loop.start) } : {}), ...(itemType === null ? {} : { itemType }) },
    };
  });
}
