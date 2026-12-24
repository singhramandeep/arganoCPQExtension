// Typed view of the Oracle function catalog (resources/catalog.json).

export interface RawCatalogEntry {
  name: string;
  category: string;
  sourceUrl: string;
  description: string;
  syntaxes: string[];
  parameters: { name: string; type: string; description: string }[];
  returnType: string | null;
  remarks: string[];
  examples: string[];
  hasImageExamples: boolean;
  variant?: string;
  /** Limits, edge cases and defaults. */
  rules?: string[];
  /** Where Oracle's documentation may be wrong, and why. */
  cautions?: string[];
}

export interface RawCatalog {
  version: number;
  source: string;
  attribution: string;
  functions: RawCatalogEntry[];
}

export interface Signature {
  label: string;
  parameters: string[];
  minArgs: number;
  maxArgs: number;
  returnType: string | null;
}

export interface CatalogFunction {
  name: string;
  category: string;
  description: string;
  deprecated: boolean;
  signatures: Signature[];
  minArgs: number;
  maxArgs: number;
  /** True when the documented argument count is reliable enough for diagnostics. */
  arityKnown: boolean;
  entry: RawCatalogEntry;
  /** Every documented form when several entries share the name, such as both forms of getdate. */
  forms?: CatalogFunction[];
}

export interface Catalog {
  lookup(name: string): CatalogFunction | undefined;
  names(): string[];
  functions(): CatalogFunction[];
  attribution: string;
}

const NON_CALLABLE_CATEGORIES = /^(Constants|Conditions and Loops)$/;
const UNRELIABLE_SYNTAX = /\(or\b|\bor\b.*\bor\b|<ValueType>/i;

function isIdentChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function findCall(name: string, syntax: string): { open: number; prefix: string } | null {
  const lower = syntax.toLowerCase();
  const needle = name.toLowerCase();
  let from = 0;
  for (;;) {
    const at = lower.indexOf(needle, from);
    if (at === -1) return null;
    const after = syntax.slice(at + needle.length).match(/^\s*\(/);
    if (after !== null && !isIdentChar(syntax[at - 1])) return { open: at + needle.length + after[0].length - 1, prefix: syntax.slice(0, at).trim() };
    from = at + 1;
  }
}

function splitTopLevel(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of inner) {
    if (ch === "(" || ch === "<" || ch === "{") depth++;
    if (ch === ")" || ch === ">" || ch === "}") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}

/** The name in a documented parameter: `String[] names` -> `names`. */
export function parameterName(parameter: string): string {
  return parameter.slice(parameter.lastIndexOf(" ") + 1);
}

/** The parameters of a documented call. One inside `[ ]` is optional, but `String[]` is an array type. */
export function readParameters(parts: readonly string[]): { text: string; optional: boolean }[] {
  let depth = 0;
  return parts.map((part) => {
    const plain = part.replace(/\[\]/g, "\u0000");
    let optional = depth > 0;
    for (const ch of plain) {
      if (ch === "[") depth++;
      else if (ch === "]") depth--;
      else if (!/\s/.test(ch)) optional ||= depth > 0;
    }
    return { text: plain.replace(/[[\]]/g, "").replace(/\u0000/g, "[]").trim(), optional };
  });
}

/** Parses a documented syntax line such as `Boolean getboolean(Record record, String fieldName)`. */
export function parseSyntax(name: string, syntax: string): Signature | null {
  const call = findCall(name, syntax);
  if (call === null) return null;
  let depth = 0;
  let close = -1;
  for (let i = call.open; i < syntax.length; i++) {
    if (syntax[i] === "(") depth++;
    if (syntax[i] === ")" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close === -1) return null;
  const parts = splitTopLevel(syntax.slice(call.open + 1, close));
  // `{'name': value, ...}` is one argument that holds a list.
  const variadic = parts.some((p) => p.includes("...") && !p.startsWith("{"));
  const real = parts.filter((p) => p !== "..." && p !== "[...]");
  const read = readParameters(real);
  const optional = read.filter((p) => p.optional).length;
  const parameters = read.map((p) => p.text.replace(/\.\.\./g, "").trim());
  const returnType = /^[A-Za-z<>[\]|\s]+$/.test(call.prefix) && call.prefix !== "" ? call.prefix : null;
  return {
    label: syntax.trim(),
    parameters,
    minArgs: parameters.length - optional,
    maxArgs: variadic ? Infinity : parameters.length,
    returnType,
  };
}

function signaturesOf(entry: RawCatalogEntry): Signature[] {
  const candidates = entry.syntaxes.length > 0 ? entry.syntaxes : entry.remarks.filter((r) => /^[A-Za-z<>[\]\s]*\b[A-Za-z_]+\s*\(/.test(r) && r.length < 200);
  const signatures: Signature[] = [];
  for (const candidate of candidates) {
    const signature = parseSyntax(entry.name, candidate);
    if (signature !== null && !signatures.some((s) => s.label === signature.label)) signatures.push(signature);
  }
  return signatures;
}

function toFunction(entry: RawCatalogEntry): CatalogFunction {
  const signatures = signaturesOf(entry);
  const reliable =
    signatures.length > 0 &&
    !NON_CALLABLE_CATEGORIES.test(entry.category) &&
    !entry.syntaxes.some((s) => UNRELIABLE_SYNTAX.test(s));
  return {
    name: entry.name,
    category: entry.category,
    description: entry.description,
    deprecated: /deprecated/i.test(entry.description),
    signatures,
    minArgs: signatures.length === 0 ? 0 : Math.min(...signatures.map((s) => s.minArgs)),
    maxArgs: signatures.length === 0 ? Infinity : Math.max(...signatures.map((s) => s.maxArgs)),
    arityKnown: reliable,
    entry,
  };
}

/** Argument counts seen in real scripts, per lower-case function name (resources/arity-observed.json). */
export type ObservedArity = Record<string, { min: number; max: number; count: number }>;

/** The documentation is incomplete (optional parameters, overloads), so real usage widens the accepted range. */
function widenWithObserved(fn: CatalogFunction, observed: ObservedArity): CatalogFunction {
  const seen = observed[fn.name.toLowerCase()];
  if (seen === undefined) return fn;
  return { ...fn, minArgs: Math.min(fn.minArgs, seen.min), maxArgs: Math.max(fn.maxArgs, seen.max) };
}

export function createCatalog(raw: RawCatalog, observed: ObservedArity = {}): Catalog {
  const all = raw.functions.map(toFunction);
  const byName = new Map<string, CatalogFunction>();
  for (const fn of all) {
    const key = fn.name.toLowerCase();
    const existing = byName.get(key);
    // Two entries can share a name (e.g. both forms of getdate): merge their signatures.
    byName.set(key, existing === undefined ? fn : mergeVariants(existing, fn));
  }
  for (const [key, fn] of byName) byName.set(key, widenWithObserved(fn, observed));
  return {
    lookup: (name) => byName.get(name.toLowerCase()),
    names: () => [...byName.values()].map((f) => f.name),
    functions: () => [...byName.values()],
    attribution: raw.attribution,
  };
}

/** The form of a function that a call with this many arguments uses. */
export function formFor(fn: CatalogFunction, argumentCount: number): CatalogFunction {
  return fn.forms?.find((f) => f.minArgs <= argumentCount && argumentCount <= f.maxArgs) ?? fn;
}

function mergeVariants(a: CatalogFunction, b: CatalogFunction): CatalogFunction {
  const signatures = [...a.signatures, ...b.signatures];
  return {
    ...a,
    signatures,
    minArgs: signatures.length === 0 ? 0 : Math.min(...signatures.map((s) => s.minArgs)),
    maxArgs: signatures.length === 0 ? Infinity : Math.max(...signatures.map((s) => s.maxArgs)),
    arityKnown: a.arityKnown && b.arityKnown,
    forms: [...(a.forms ?? [a]), ...(b.forms ?? [b])],
  };
}
