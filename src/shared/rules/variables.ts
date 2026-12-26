import { areNamesChecked, workspaceScriptOf } from "../open-workspace.ts";
import { assignedNames, isAssignedBefore, readIdentifiers, usedVariableNames, walk } from "../analysis.ts";
import type { Identifier } from "../ast.ts";
import { LINE_ONLY_ATTRIBUTES } from "../attributes.ts";
import type { Diagnostic, Severity } from "../diagnostics.ts";
import { NON_PARAMETER_NAMES } from "../meta.ts";
import type { ScriptContext } from "../script-context.ts";

/** What a script may read without assigning it, and how to report a name it cannot. */
interface CheckScope {
  /** Diagnostic code; commerce scripts use "undefined-attribute" (quick fixes depend on it). */
  code: "undefined-variable" | "undefined-attribute";
  parameters: string[];
  attributes: Set<string>;
  severity: Severity;
  message: (name: string) => string;
}

function isImplicit(name: string): boolean {
  return name.startsWith("_") || NON_PARAMETER_NAMES.has(name.toLowerCase());
}

function commerceAttributes(ctx: ScriptContext): Set<string> {
  const { meta } = ctx;
  return new Set([...(meta?.mainDocAttributes ?? []), ...(meta?.subDocAttributes ?? []), ...(meta?.systemAttributes ?? []), ...(meta?.namesFromCpq ?? [])]);
}

const UTIL_MESSAGE = (name: string): string => `'${name}' is not defined: util scripts only see their parameters`;

function utilScope(ctx: ScriptContext): CheckScope | null {
  const base = { code: "undefined-variable" as const, attributes: new Set<string>(), severity: "error" as const, message: UTIL_MESSAGE };
  if (ctx.parameterNames !== null) return { ...base, parameters: ctx.parameterNames };
  return ctx.options.undefinedVariablesWithoutMetadata ? { ...base, parameters: [] } : null;
}

function commerceScope(ctx: ScriptContext): CheckScope | null {
  if (!ctx.options.commerceUndefinedAttributes || ctx.meta === null) return null;
  const message = (name: string): string => `'${name}' is not in this script's attribute lists`;
  return { code: "undefined-attribute", parameters: ctx.parameterNames ?? [], attributes: commerceAttributes(ctx), severity: "warning", message };
}

/** Files outside the library layout have no metadata, so they are checked as scripts that take no parameters. */
function outsideLayoutScope(ctx: ScriptContext): CheckScope {
  const message = (name: string): string => `'${name}' is not defined: assign it first, or move this file into a library folder`;
  return { code: "undefined-variable", parameters: ctx.parameterNames ?? [], attributes: new Set(), severity: "warning", message };
}

/** Only a script of the Open Workspace whose product was read completely; one missing list can hold the name. */
function configurationScope(ctx: ScriptContext): CheckScope | null {
  const known = workspaceScriptOf(ctx.path)?.area === "openWorkspace" ? ctx.index.configAttributes(ctx.path) : null;
  if (known === null || known.missing === "unknown") return null;
  const isCertain = known.missing === "wrong";
  const message = (name: string): string => `'${name}' is not found in this product, its line or its family${isCertain ? ", or in All Products" : "; it may be an All Products attribute"}`;
  const attributes = new Set([...known.attributes.map((a) => a.attribute.variableName), ...ctx.index.namesOfCpqVersion(ctx.path)]);
  return { code: "undefined-variable", parameters: [], attributes, severity: isCertain ? "warning" : "information", message };
}

/** Null when the names are not checked: in All Code, and in configuration whose attributes are not known. */
export function checkScope(ctx: ScriptContext): CheckScope | null {
  if (ctx.kind === null && ctx.index.configAttributes(ctx.path) !== null) return configurationScope(ctx);
  if (!areNamesChecked(ctx.path, ctx.kind)) return null;
  if (ctx.kind === null) return outsideLayoutScope(ctx);
  return ctx.kind === "util" ? utilScope(ctx) : commerceScope(ctx);
}

/** `metadata` and `layout` let quick fixes know whether adding to a meta file is possible. */
function undefinedDiagnostic(id: Identifier, scope: CheckScope, ctx: ScriptContext): Diagnostic {
  const data: Record<string, string> = { name: id.name, metadata: ctx.meta === null ? "missing" : "present", layout: ctx.kind ?? "outside" };
  let message = scope.message(id.name);
  if (scope.code === "undefined-attribute") {
    const known = ctx.index.lookupCommerceAttribute(ctx.path, id.name);
    if (known !== undefined) {
      data.attrList = known.scope;
      const labelNote = known.attribute.label !== "" ? ` (${known.attribute.label})` : "";
      message = `'${id.name}'${labelNote} is a valid CPQ attribute but not declared in this script's ${known.scope}`;
    } else if (ctx.index.commerceAttributes(ctx.path).length > 0) {
      message = `'${id.name}' is not in this script's attribute lists or attributes.json (possible typo)`;
    }
  }
  return { code: scope.code, severity: scope.severity, message, start: id.start, end: id.end, data };
}

/** Names that look like a header or line attribute. */
export function hasAttributeEnding(name: string): boolean {
  return name.endsWith("_t") || name.endsWith("_l");
}

function isCommerceAttrCandidate(ctx: ScriptContext, name: string): boolean {
  return hasAttributeEnding(name) || ctx.index.lookupCommerceAttribute(ctx.path, name) !== undefined;
}

/** Writes, except to a parameter (that changes only the local value), and `line.<attr>`. */
function commerceExtraAttributeRefs(ctx: ScriptContext, parameters: ReadonlySet<string>): Identifier[] {
  const refs: Identifier[] = [];
  walk(ctx.program, (node) => {
    if (node.kind === "Assign" && node.target.kind === "Identifier" && !parameters.has(node.target.name) && isCommerceAttrCandidate(ctx, node.target.name)) {
      refs.push(node.target);
    } else if (
      node.kind === "Member" &&
      node.object.kind === "Identifier" &&
      node.object.name !== "util" &&
      node.object.name !== "commerce" &&
      isCommerceAttrCandidate(ctx, node.property.name)
    ) {
      refs.push(node.property);
    }
  });
  return refs;
}

const USED_BEFORE_ASSIGNED = (name: string): string =>
  `'${name}' is used before it is assigned; assign it above this use (for example ${name} = ""; before the if/for)`;

/**
 * Names that are read but never assigned or passed in. Util scripts report them as errors (their scope is their parameters),
 * commerce scripts when a -meta.json exists (including writes and line.<attr> access for _t/_l or known attributes),
 * and files outside the library layout as warnings.
 *
 * A local counts as assigned for a read only when an assignment (or for-binding) appears above that read
 * in an enclosing block — nested-only assignments do not cover uses outside that block.
 */
function bareLineOnlyAttributeDiagnostics(ctx: ScriptContext): Diagnostic[] {
  if (ctx.kind !== "commerce") return [];
  const diags: Diagnostic[] = [];
  for (const id of readIdentifiers(ctx.program)) {
    if (!LINE_ONLY_ATTRIBUTES.has(id.name) || isAssignedBefore(ctx.program, id.name, id.start)) continue;
    diags.push({
      code: "undefined-attribute",
      severity: "error",
      message: `'${id.name}' is a line-only attribute; read it on a transactionLine loop variable (for example line.${id.name}) and never at header level`,
      start: id.start,
      end: id.end,
      data: { name: id.name, lineOnly: "true", metadata: ctx.meta === null ? "missing" : "present", layout: ctx.kind },
    });
  }
  return diags;
}

export function undefinedVariableRule(ctx: ScriptContext): Diagnostic[] {
  const diags = bareLineOnlyAttributeDiagnostics(ctx);
  const scope = checkScope(ctx);
  if (scope === null) return diags;
  const parameters = new Set(scope.parameters);
  const assignedSomewhere = assignedNames(ctx.program);
  const reported = new Set<number>(diags.map((d) => d.start));

  for (const id of readIdentifiers(ctx.program)) {
    if (reported.has(id.start) || scope.attributes.has(id.name) || isImplicit(id.name) || parameters.has(id.name)) continue;
    if (isAssignedBefore(ctx.program, id.name, id.start)) continue;
    reported.add(id.start);
    if (assignedSomewhere.has(id.name)) {
      diags.push({
        code: "undefined-variable",
        severity: scope.severity,
        message: USED_BEFORE_ASSIGNED(id.name),
        start: id.start,
        end: id.end,
        data: { name: id.name, metadata: ctx.meta === null ? "missing" : "present", layout: ctx.kind ?? "outside" },
      });
    } else {
      diags.push(undefinedDiagnostic(id, scope, ctx));
    }
  }

  if (scope.code === "undefined-attribute") {
    for (const id of commerceExtraAttributeRefs(ctx, parameters)) {
      if (reported.has(id.start) || scope.attributes.has(id.name) || isImplicit(id.name)) continue;
      reported.add(id.start);
      diags.push(undefinedDiagnostic(id, scope, ctx));
    }
  }

  return diags;
}

/** Variables that are assigned but never read. */
export function unusedVariableRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.standards.unusedVariable) return [];
  const reads = usedVariableNames(ctx.program);
  // The value of an attribute is read by CPQ, not by the script.
  const attributes = new Set(ctx.index.configAttributes(ctx.path)?.attributes.map((a) => a.attribute.variableName));
  const reported = new Set<string>();
  const result: Diagnostic[] = [];
  walk(ctx.program, (node) => {
    if (node.kind !== "Assign" || node.target.kind !== "Identifier") return;
    const { name } = node.target;
    if (reads.has(name) || attributes.has(name) || reported.has(name) || name.startsWith("_")) return;
    reported.add(name);
    result.push({ code: "unused-variable", severity: "hint", message: `'${name}' is assigned but never used`, start: node.target.start, end: node.target.end, tag: "unnecessary" });
  });
  return result;
}
