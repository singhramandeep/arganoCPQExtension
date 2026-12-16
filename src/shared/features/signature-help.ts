import type { CallExpression } from "../ast.ts";
import type { ScriptContext } from "../script-context.ts";
import { enclosingCall, libraryPrefix } from "../symbols.ts";
import { librarySignature } from "./docs.ts";
import { escapeMarkdown } from "./markdown.ts";

export interface SignatureInfo {
  label: string;
  documentation?: string;
  parameters: string[];
}

export interface SignatureHelp {
  signatures: SignatureInfo[];
  activeParameter: number;
}

function libraryHelp(ctx: ScriptContext, call: CallExpression): SignatureInfo[] {
  if (call.callee.kind !== "Member" || call.callee.object.kind !== "Identifier") return [];
  const kind = libraryPrefix(call.callee.object.name);
  if (kind === null) return [];
  const target = ctx.index.resolve(ctx.path, kind, call.callee.property.name);
  if (target === undefined) return [];
  const description = target.meta?.description;
  return [{ label: librarySignature(target), documentation: description === undefined ? undefined : escapeMarkdown(description), parameters: target.meta?.parameters.map((p) => `${p.name}: ${p.type}`) ?? [] }];
}

function builtinHelp(ctx: ScriptContext, call: CallExpression): SignatureInfo[] {
  if (call.callee.kind !== "Identifier") return [];
  const fn = ctx.catalog.lookup(call.callee.name);
  if (fn === undefined) return [];
  return fn.signatures.map((s) => ({ label: s.label, documentation: fn.description, parameters: s.parameters }));
}

export function signatureHelpAt(ctx: ScriptContext, offset: number): SignatureHelp | null {
  const context = enclosingCall(ctx.program, ctx.parsed.tokens, offset);
  if (context === null) return null;
  const signatures = [...libraryHelp(ctx, context.call), ...builtinHelp(ctx, context.call)];
  return signatures.length === 0 ? null : { signatures, activeParameter: context.activeParameter };
}
