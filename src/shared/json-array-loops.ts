// Loops written directly over a JsonArray (`for item in items`), which BML does not allow: finding them and rewriting them. Pure.

import { walk } from "./analysis.ts";
import type { AstNode } from "./analysis.ts";
import type { Expression, ForStatement, Program } from "./ast.ts";
import type { MetaParameter } from "./meta.ts";
import { parse } from "./parser.ts";
import { expressionTypes } from "./return-type.ts";

/** The `for` loops whose collection is certainly a JsonArray. */
export function findJsonArrayLoops(program: Program, parameters: readonly MetaParameter[]): ForStatement[] {
  const typeOf = expressionTypes(program, parameters);
  const loops: ForStatement[] = [];
  walk(program, (node) => {
    if (node.kind === "For" && typeOf(node.iterable)?.toLowerCase() === "jsonarray") loops.push(node);
  });
  return loops;
}

/** The value type to read each item as, when the loop shows it: `jsonget(item, ...)` needs "json", `json(item)` needs text. */
export function itemTypeOf(loop: ForStatement): string | null {
  const isItem = (node: Expression | undefined): boolean => node?.kind === "Identifier" && node.name === loop.variable.name;
  const types = new Set<string>();
  walk(loop.body, (node) => {
    if (node.kind === "Binary" && ((isItem(node.left) && node.right.kind === "String") || (isItem(node.right) && node.left.kind === "String"))) types.add("string");
    if (node.kind !== "Call" || node.callee.kind !== "Identifier" || !isItem(node.args[0])) return;
    const name = node.callee.name.toLowerCase();
    if (name === "json" || name === "jsonarray") types.add("string");
    else if (name.startsWith("jsonarray")) types.add("jsonarray");
    else if (name.startsWith("json")) types.add("json");
  });
  return types.size === 1 ? [...types][0] : null;
}

function freeName(program: Program, wanted: string): string {
  const taken = new Set<string>();
  walk(program, (node) => {
    if (node.kind === "Identifier") taken.add(node.name);
  });
  let name = wanted;
  for (let n = 2; taken.has(name); n++) name = `${wanted}${n}`;
  return name;
}

/**
 * Rewrites the direct loop that starts at `start` to `range(jsonarraysize(...))` with `jsonarrayget`. Null when no loop
 * starts there, or when a rewrite could change the script: a body without braces, or a comment in the loop's first line.
 */
export function convertJsonArrayLoop(source: string, start: number, type?: string): string | null {
  const { program } = parse(source);
  const found: { loop: ForStatement; parent: AstNode | null }[] = [];
  walk(program, (node, parent) => {
    if (node.kind === "For" && node.start === start) found.push({ loop: node, parent });
  });
  if (found.length === 0) return null;
  const [{ loop, parent }] = found;
  const { variable, iterable, body } = loop;
  if (variable.name === "" || source[body.start] !== "{") return null;
  if (/\/[/*]/.test(source.slice(start, iterable.start) + source.slice(iterable.end, body.start))) return null;

  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const indent = /^[ \t]*/.exec(source.slice(source.lastIndexOf("\n", start - 1) + 1, start))![0];
  const item = variable.name;
  const index = freeName(program, `${item}Index`);
  const collection = source.slice(iterable.start, iterable.end);
  let list = collection;
  let before = "";
  if (iterable.kind !== "Identifier") {
    // A call as the collection would run again for every item, so its result gets a name first. That takes a second
    // statement, which a parent without braces cannot hold.
    if (parent?.kind !== "Program" && (parent?.kind !== "Block" || source[parent.start] !== "{")) return null;
    list = freeName(program, `${item}List`);
    before = `${list} = ${collection};${eol}${indent}`;
  }
  const head = `${before}for ${index} in range(jsonarraysize(${list})) {${eol}${indent}\t${item} = jsonarrayget(${list}, ${index}, "${type ?? itemTypeOf(loop) ?? "json"}");`;
  return source.slice(0, start) + head + source.slice(body.start + 1);
}
