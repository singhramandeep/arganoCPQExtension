// Which prints of a script can run, and debug text that is collected instead of printed. A print behind a DEBUG Print
// Switch that is off is harmless, so it is not reported; collecting debug text is, also when the switch is off.

import { childrenOf, variablesInText, walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { AssignStatement, CallExpression, Expression, PrintStatement, Program } from "./ast.ts";

/** A switch or debug variable is recognised by its name. */
const isDebugName = (name: string): boolean => /debug/i.test(name);

/** The name of each switch that is off, with the offset where the script sets it. */
export type SwitchesOff = ReadonlyMap<string, number>;

/** The local variables with "debug" in their name that the script only ever sets to `false`. */
export function switchesOff(program: Program): SwitchesOff {
  const off = new Map<string, number>();
  const other = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "For") other.add(node.variable.name);
    if (node.kind !== "Assign" || node.target.kind !== "Identifier" || !isDebugName(node.target.name)) return;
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

/** How a script uses one variable. A place is the outermost debug block it is in, or null outside one. */
interface Usage {
  /** Assignments that make it a new string builder. */
  builders: AssignStatement[];
  otherAssignments: number;
  /** Where it is made, appended to and printed. */
  places: Set<AstNode | null>;
  appends: number;
  prints: number;
  /** Prints behind a debug switch. */
  debugPrints: number;
  otherReads: number;
  /** Variables that hold its text (`text = sbtostring(name);`). */
  copies: string[];
}

const isCallTo = (node: AstNode, name: string): node is CallExpression => node.kind === "Call" && node.callee.kind === "Identifier" && node.callee.name.toLowerCase() === name;

function mentionsDebug(condition: Expression): boolean {
  let found = false;
  walk(condition, (node) => {
    if (node.kind === "Identifier" && isDebugName(node.name)) found = true;
  });
  return found;
}

/** `check`: in the condition of a debug block, where looking at the text (`text <> ""`) is part of printing it. */
type Reading = "code" | "print" | "check";

function variableUsage(program: Program): Map<string, Usage> {
  const usage = new Map<string, Usage>();
  const usageOf = (name: string): Usage => {
    const known = usage.get(name) ?? { builders: [], otherAssignments: 0, places: new Set(), appends: 0, prints: 0, debugPrints: 0, otherReads: 0, copies: [] };
    usage.set(name, known);
    return known;
  };
  const visit = (node: AstNode, reading: Reading, debugBlock: AstNode | null): void => {
    if (node.kind === "Identifier") {
      const used = usageOf(node.name);
      if (reading === "code") used.otherReads++;
      if (reading !== "print") return;
      used.prints++;
      used.places.add(debugBlock);
      if (debugBlock !== null) used.debugPrints++;
      return;
    }
    if (node.kind === "String") {
      // A bmql query reads variables as $name.
      if (reading === "code") for (const name of variablesInText(node.value)) usageOf(name).otherReads++;
      return;
    }
    if (node.kind === "Assign" && node.target.kind === "Identifier") {
      const target = usageOf(node.target.name);
      if (isCallTo(node.value, "stringbuilder")) {
        target.builders.push(node);
        target.places.add(debugBlock);
      } else target.otherAssignments++;
      const [text] = isCallTo(node.value, "sbtostring") ? node.value.args : [];
      if (text?.kind === "Identifier") usageOf(text.name).copies.push(node.target.name);
      else visit(node.value, reading, debugBlock);
      return;
    }
    if (isCallTo(node, "sbappend") && node.args[0]?.kind === "Identifier") {
      const builder = usageOf(node.args[0].name);
      builder.appends++;
      builder.places.add(debugBlock);
      for (const arg of node.args.slice(1)) visit(arg, reading, debugBlock);
      return;
    }
    if (node.kind === "Call") {
      if (node.callee.kind !== "Identifier") visit(node.callee, reading, debugBlock);
      for (const arg of node.args) visit(arg, reading, debugBlock);
      return;
    }
    if (node.kind === "If") {
      for (const { condition, body } of node.branches) {
        const isDebug = mentionsDebug(condition);
        visit(condition, isDebug || debugBlock !== null ? "check" : reading, debugBlock);
        visit(body, reading, debugBlock ?? (isDebug ? body : null));
      }
      if (node.alternate !== null) visit(node.alternate, reading, debugBlock);
      return;
    }
    for (const child of childrenOf(node)) visit(child, node.kind === "Print" ? "print" : reading, debugBlock);
  };
  visit(program, "code", null);
  return usage;
}

/**
 * The string builders whose text only ever goes to a debug print: messages saved up instead of printed where they
 * happen. A `throwerror` loses them, and they may be built even when the switch is off. One that is made, filled and
 * printed inside a single debug block loses nothing, so it is left alone.
 */
export function collectedDebugText(program: Program): AssignStatement[] {
  const usage = variableUsage(program);
  const found: AssignStatement[] = [];
  for (const [name, builder] of usage) {
    if (builder.builders.length === 0 || builder.appends === 0 || builder.otherAssignments > 0) continue;
    const texts = [builder, ...builder.copies.map((copy) => usage.get(copy)!)];
    if (texts.some((t) => t.otherReads > 0) || texts.slice(1).some((t) => t.copies.length > 0 || t.appends > 0)) continue;
    if (!texts.some((t) => t.prints > 0)) continue;
    if (!isDebugName(name) && !texts.some((t) => t.debugPrints > 0)) continue;
    const places = new Set(texts.flatMap((t) => [...t.places]));
    if (places.size > 1 || places.has(null)) found.push(builder.builders[0]);
  }
  return found;
}
