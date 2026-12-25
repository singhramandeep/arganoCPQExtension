// Completions inside string literals: the SELECT columns in `get*(record, "...")` for a loop over a BMQL recordset,
// and the attribute names of commerce return strings (`"1~<attr>~"` for header writes, `"~<attr>~"` for line writes).
// The string is found from the lexer's tokens, so escapes, comments and multi-line calls are handled.
// Each function returns null when the cursor is not in its context, so the caller can try the next one. Pure.

import { walk } from "../analysis.ts";
import type { ForStatement, Program } from "../ast.ts";
import { RECORD_GETTERS, resultsetLoops } from "../rules/bmql-resultset.ts";
import { attributeListOf, scopeOfDocumentNumber } from "../return-strings.ts";
import type { ReturnStringScope } from "../return-strings.ts";
import type { ScriptContext } from "../script-context.ts";
import type { CommerceAttributeEntry } from "../workspace-index.ts";
import type { CompletionEntry } from "./completion.ts";
import { attributeMarkdown } from "./attribute-docs.ts";

/** How far back from a string literal to look for the call that holds it. */
const CALL_PREFIX_CHARS = 1000;
/** A bare getter call (not `util.get(`) whose record argument is an identifier, right before the string. */
const GETTER_BEFORE = new RegExp(`(?<![\\w.])(?:${[...RECORD_GETTERS].join("|")})\\s*\\(\\s*([A-Za-z_]\\w*)\\s*,\\s*$`, "i");
/** `sbappend(` with no parenthesis before a line document number and the string; a nested call stops the match. */
const LINE_WRITE_BEFORE = /\bsbappend\s*\([^();]*?,\s*(?:[A-Za-z_][\w.]*\._document_number|(\d+))\s*,\s*$/i;
/** Concatenation with a line document number right before `"~..."`, e.g. `l._document_number + "~"`. */
const LINE_CONCAT_BEFORE = /(?:[A-Za-z_][\w.]*\._document_number|(?<![\w.])(\d+))\s*\+\s*$/i;
const NUMBERED_TYPING = /(?:^|\|)(\d+)~[A-Za-z0-9_]*$/;
const LINE_TYPING = /^~[A-Za-z0-9_]*$/;
const TILDE_AFTER_NAME = /^[A-Za-z0-9_]*~/;

/** Completion entry for a commerce attribute from attributes.json, labelled with its scope and type. `position`: its place in the Attributes panel's order. */
export function attributeEntry(entry: CommerceAttributeEntry, position: number): CompletionEntry {
  const scopeLabel = { mainDocAttributes: "Header", subDocAttributes: "Line", systemAttributes: "System" }[entry.scope];
  const typeLabel = entry.attribute.type ?? "attribute";
  const labelSuffix = entry.attribute.label !== "" ? ` — ${entry.attribute.label}` : "";
  return {
    label: entry.attribute.variableName,
    kind: "variable",
    detail: `${scopeLabel} (${typeLabel})${labelSuffix}`,
    documentation: attributeMarkdown(entry),
    sortText: `1${String(position).padStart(5, "0")}`,
  };
}

function insideComment(ctx: ScriptContext, offset: number): boolean {
  return ctx.parsed.comments.some((c) => c.start < offset && (c.block ? offset < c.end : offset <= c.end));
}

function stringTokenAt(ctx: ScriptContext, offset: number) {
  return ctx.parsed.tokens.find((t) => {
    const terminated = t.text.length > 1 && t.text.endsWith('"');
    return t.kind === "string" && t.start < offset && (terminated ? offset < t.end : offset <= t.end);
  });
}

/** Whether the cursor is inside a string literal or a comment. */
export function insideStringOrComment(ctx: ScriptContext, offset: number): boolean {
  return insideComment(ctx, offset) || stringTokenAt(ctx, offset) !== undefined;
}

interface OpenString {
  /** Offset of the opening quote. */
  start: number;
  /** Text between the opening quote and the cursor. */
  content: string;
  /** Source text just before the opening quote (the call that holds the string). */
  before: string;
}

/** The string literal the cursor is inside; null inside a comment or outside any string. */
function openStringAt(ctx: ScriptContext, offset: number): OpenString | null {
  if (insideComment(ctx, offset)) return null;
  const token = stringTokenAt(ctx, offset);
  if (token === undefined) return null;
  return {
    start: token.start,
    content: ctx.source.slice(token.start + 1, offset),
    before: ctx.source.slice(Math.max(0, token.start - CALL_PREFIX_CHARS), token.start),
  };
}

/** The innermost `for variable in ...` loop whose body contains `offset`. */
function innermostLoopOver(program: Program, variable: string, offset: number): ForStatement | undefined {
  let best: ForStatement | undefined;
  walk(program, (node) => {
    if (node.kind !== "For" || node.variable.name !== variable) return;
    if (offset < node.body.start || offset > node.body.end) return;
    if (best === undefined || node.body.start > best.body.start) best = node;
  });
  return best;
}

/** SELECT columns for `get*(record, "|")` inside `for record in <BMQL recordset>`; null when the cursor is elsewhere. */
export function resultsetFieldCompletions(ctx: ScriptContext, offset: number): CompletionEntry[] | null {
  const literal = openStringAt(ctx, offset);
  const getter = literal === null ? null : GETTER_BEFORE.exec(literal.before);
  if (getter === null) return null;
  const loop = innermostLoopOver(ctx.program, getter[1], offset);
  const recordset = loop === undefined ? undefined : resultsetLoops(ctx.program).find((r) => r.bodyStart === loop.body.start);
  if (recordset === undefined) return null;
  return recordset.columns.map((name, index) => ({
    label: name,
    kind: "variable",
    detail: "column in the BMQL SELECT clause",
    sortText: String(index).padStart(4, "0"),
  }));
}

/** Whether the string is a line write: `sbappend(sb, <line doc>, "~...")` or `<line doc> + "~..."`, not document 1. */
function isLineWriteCall(before: string): boolean {
  const match = LINE_WRITE_BEFORE.exec(before) ?? LINE_CONCAT_BEFORE.exec(before);
  if (match === null) return false;
  return match[1] === undefined || scopeOfDocumentNumber(Number(match[1])) === "line";
}

/** Scope of the return string being typed, or null: `1~` is header, `2~` and up are line, a leading `~` is a line write. */
function typedReturnScope(literal: OpenString): ReturnStringScope | null {
  const numbered = NUMBERED_TYPING.exec(literal.content);
  if (numbered !== null) return scopeOfDocumentNumber(Number(numbered[1]));
  return LINE_TYPING.test(literal.content) && isLineWriteCall(literal.before) ? "line" : null;
}

/**
 * Attributes for the scope of the return string being typed in a commerce script. Accepting one inserts `name~`,
 * unless a `~` already follows the name. Null when the cursor is not at an attribute position.
 */
export function returnStringAttributeCompletions(ctx: ScriptContext, offset: number): CompletionEntry[] | null {
  if (ctx.kind !== "commerce") return null;
  const literal = openStringAt(ctx, offset);
  const scope = literal === null ? null : typedReturnScope(literal);
  if (scope === null) return null;
  const list = attributeListOf(scope);
  const suffix = TILDE_AFTER_NAME.test(ctx.source.slice(offset, offset + 100)) ? "" : "~";
  return ctx.index
    .returnStringAttributes(ctx.path, list)
    .filter((entry) => !entry.wrong)
    .map((entry, position) => {
      const name = entry.dataName ?? entry.attribute.variableName;
      return { ...attributeEntry(entry, position), label: name, insertText: `${name}${suffix}` };
    });
}
