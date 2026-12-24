// Which prints of a script can run. A print behind a DEBUG Print Switch that is off is harmless, so nothing reports it.

import { childrenOf, walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { Expression, PrintStatement, Program } from "./ast.ts";

/** The name of each switch that is off, with the offset where the script sets it. */
export type SwitchesOff = ReadonlyMap<string, number>;

/** The local variables with "debug" in their name that the script only ever sets to `false`. */
export function switchesOff(program: Program): SwitchesOff {
  const off = new Map<string, number>();
  const other = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "For") other.add(node.variable.name);
    if (node.kind !== "Assign" || node.target.kind !== "Identifier" || !/debug/i.test(node.target.name)) return;
    const { name } = node.target;
    if (node.value.kind === "Boolean" && !node.value.value) off.set(name, Math.min(off.get(name) ?? Infinity, node.start));
    else other.add(name);
  });
  for (const name of other) off.delete(name);
  return off;
}

/** True when the condition can never hold, because one of `switches` has to be on for it. */
export function isSwitchedOff(condition: Expression, switches: SwitchesOff): boolean {
  // Read before it is set, the name still holds something else, such as a parameter.
  if (condition.kind === "Identifier") return (switches.get(condition.name) ?? Infinity) < condition.start;
  if (condition.kind !== "Binary") return false;
  const { operator, left, right } = condition;
  if (operator === "and") return isSwitchedOff(left, switches) || isSwitchedOff(right, switches);
  if (operator === "or") return isSwitchedOff(left, switches) && isSwitchedOff(right, switches);
  return operator === "==" && right.kind === "Boolean" && right.value && isSwitchedOff(left, switches);
}

/** Every print that can run: bare ones, and ones behind a switch that is on or whose value the script does not show. */
export function activePrints(program: Program): PrintStatement[] {
  const switches = switchesOff(program);
  const prints: PrintStatement[] = [];
  const stack: AstNode[] = [program];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.kind === "Print") prints.push(node);
    if (node.kind === "If") {
      stack.push(...node.branches.filter((b) => !isSwitchedOff(b.condition, switches)).map((b) => b.body));
      if (node.alternate !== null) stack.push(node.alternate);
    } else {
      stack.push(...childrenOf(node));
    }
  }
  return prints.sort((a, b) => a.start - b.start);
}
