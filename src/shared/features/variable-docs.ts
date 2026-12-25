// Markdown for the names a script defines itself: its local variables, its loop variables and its parameters.

import { walk } from "../analysis.ts";
import type { AssignStatement, Expression, ForStatement } from "../ast.ts";
import { buildLineStarts, lineOf } from "../lines.ts";
import type { MetaParameter } from "../meta.ts";
import { expressionTypes } from "../return-type.ts";
import type { ScriptContext } from "../script-context.ts";
import { commandLink, OPEN_SCRIPT_LINE_COMMAND } from "./hover-commands.ts";
import type { ScriptLineArg } from "./hover-commands.ts";
import { codeBlock, inlineCode } from "./markdown.ts";

const MAX_VALUE_LENGTH = 80;

export function parameterMarkdown(ctx: ScriptContext, parameter: MetaParameter): string {
  const title = codeBlock("bml", `(parameter) ${parameter.name}: ${parameter.type}`);
  // Without a Meta file the parameters come from the generated header.
  return ctx.meta === null ? title : `${title}\n\n*Declared in \`-meta.json\`*`;
}

/** The code between two offsets on one line, without comments, at most 80 characters long. */
function shortCode(ctx: ScriptContext, start: number, end: number): string {
  let text = "";
  let previousEnd = start;
  for (const token of ctx.parsed.tokens) {
    if (token.start < start || token.end > end) continue;
    if (text !== "" && token.start > previousEnd) text += " ";
    text += ctx.source.slice(token.start, token.end).replace(/\s*[\r\n]+\s*/g, " ");
    previousEnd = token.end;
  }
  const characters = [...text];
  return characters.length <= MAX_VALUE_LENGTH ? text : `${characters.slice(0, MAX_VALUE_LENGTH - 1).join("")}…`;
}

/** The text of an assigned value. It is read from the `=` on, because the tree does not keep the brackets around a value. */
function valueText(ctx: ScriptContext, { target, end }: AssignStatement): string {
  const tokens = ctx.parsed.tokens.filter((t) => t.start >= target.end && t.end <= end);
  const last = tokens.at(-1);
  return shortCode(ctx, tokens[0]?.end ?? end, last?.text === ";" ? last.start : end);
}

function lineLink(ctx: ScriptContext, offset: number): string {
  const target: ScriptLineArg = { path: ctx.path, line: lineOf(buildLineStarts(ctx.source), offset) + 1 };
  return commandLink(`line ${target.line}`, OPEN_SCRIPT_LINE_COMMAND, target);
}

/** The type of a variable, or null when the code does not make it certain. A syntax error can hide an assignment. */
function certainType(ctx: ScriptContext, variable: Expression): string | null {
  if (ctx.parsed.diagnostics.some((d) => d.severity === "error")) return null;
  return expressionTypes(ctx.program, ctx.parameters ?? [])(variable);
}

/** A name that the script assigns or uses as a loop variable. `offset` is the place of the hover. */
export function localVariableMarkdown(ctx: ScriptContext, name: string, offset: number): string {
  const assignments: AssignStatement[] = [];
  const loops: ForStatement[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && node.target.name === name) assignments.push(node);
    if (node.kind === "For" && node.variable.name === name) loops.push(node);
  });
  const facts: string[] = [];
  const loop = loops.filter((l) => l.start <= offset && offset <= l.end).at(-1) ?? loops[0];
  if (loop !== undefined) {
    const list = shortCode(ctx, loop.iterable.start, loop.iterable.end);
    facts.push(`- **Loop variable**: gets each item ${list === "" ? "" : `of ${inlineCode(list)} `}in the loop on ${lineLink(ctx, loop.start)}`);
  } else if (assignments.length > 0) {
    const value = valueText(ctx, assignments[0]);
    if (value !== "") facts.push(`- **First value**: ${inlineCode(value)} on ${lineLink(ctx, assignments[0].start)}`);
  }
  if (assignments.length > 1) facts.push(`- **Assigned**: ${assignments.length} times`);
  const type = loop === undefined && assignments.length > 0 ? certainType(ctx, assignments[0].target) : null;
  const title = codeBlock("bml", `(local variable) ${name}${type === null ? "" : `: ${type}`}`);
  return facts.length === 0 ? title : `${title}\n\n${facts.join("\n")}`;
}
