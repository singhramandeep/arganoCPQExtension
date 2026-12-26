// Works out a script's return type from its `return` statements, so the metadata can follow the code.
// It answers only when every returned value has a type it is sure of; otherwise the declared type stays.

import { walk } from "./analysis.ts";
import type { Expression, Program } from "./ast.ts";
import type { MetaParameter } from "./meta.ts";
import type { ParseResult } from "./parser.ts";

/** Built-in functions that always return the same type (a test compares them with the catalog). */
export const FUNCTION_RETURN_TYPES: ReadonlyMap<string, string> = new Map([
  ...["string", "sbtostring", "lower", "upper", "trim", "substring", "replace", "join", "datetostr", "jsontostr", "jsonarraytostr", "formatascurrency"].map((name) => [name, "String"] as const),
  ...["atoi", "find", "len"].map((name) => [name, "Integer"] as const),
  ...["atof", "ceil", "round"].map((name) => [name, "Float"] as const),
  ...["startswith", "endswith", "containskey", "isnull", "isnumber"].map((name) => [name, "Boolean"] as const),
  ...["getdate", "strtojavadate", "adddays", "minusdays", "addmonths"].map((name) => [name, "Date"] as const),
  ["json", "Json"],
  ...["jsonarray", "jsonarraycopy", "jsonpathgetmultiple"].map((name) => [name, "JsonArray"] as const),
  ["split", "String[]"],
]);

/** Casts the parser reads as calls of a type name. */
const CASTS: ReadonlyMap<string, string> = new Map([["integer", "Integer"], ["float", "Float"], ["boolean", "Boolean"]]);
/** Functions whose third argument names the type of the value they return. */
const TYPED_READS = new Set(["jsonget", "jsonarrayget", "jsonpathgetsingle"]);
const DICTIONARY_TYPES = new Set(["string", "integer", "float", "boolean", "date", "anytype"]);
const BOOLEAN_OPERATORS = new Set(["or", "and", "==", "<>", "<", ">", "<=", ">="]);

function capitalized(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

/** One type for all values; Integer and Float together make Float. Null when any is unknown or they disagree. */
function commonType(types: readonly (string | null)[]): string | null {
  if (types.length === 0 || types.includes(null)) return null;
  const distinct = new Set(types);
  if (distinct.size === 1) return types[0];
  return [...distinct].every((t) => t === "Integer" || t === "Float") ? "Float" : null;
}

function readsVariable(value: Expression, name: string): boolean {
  let found = false;
  walk(value, (node) => {
    if (node.kind === "Identifier" && node.name === name) found = true;
  });
  return found;
}

class TypeReader {
  private readonly assigned = new Map<string, Expression[]>();
  private readonly known = new Map<string, string | null>();

  constructor(program: Program, parameters: readonly MetaParameter[], attributes: ReadonlyMap<string, string> = new Map()) {
    walk(program, (node) => {
      if (node.kind === "Assign" && node.target.kind === "Identifier") {
        const values = this.assigned.get(node.target.name) ?? [];
        values.push(node.value);
        this.assigned.set(node.target.name, values);
      }
    });
    // An attribute keeps its type, whatever the script gives it.
    for (const [name, type] of attributes) this.known.set(name, type);
    // Not certain: a parameter that is also assigned can hold either value, and String is what a new parameter
    // gets before anyone sets its type.
    for (const p of parameters) this.known.set(p.name, this.assigned.has(p.name) || p.type === "" || p.type === "String" ? null : p.type);
    walk(program, (node) => {
      if (node.kind === "For") this.known.set(node.variable.name, null);
    });
  }

  typeOf(node: Expression): string | null {
    switch (node.kind) {
      case "String":
        return "String";
      case "Number":
        return node.raw.includes(".") ? "Float" : "Integer";
      case "Boolean":
        return "Boolean";
      case "ArrayAlloc": {
        // The tree does not keep empty brackets, so `string[]` and `string[3][]` do not show how many dimensions there are.
        const last = node.dimensions.at(-1);
        return last === undefined || node.end - last.end > 2 ? null : `${capitalized(node.typeName)}${"[]".repeat(node.dimensions.length)}`;
      }
      case "ArrayLiteral":
        return node.typeName === null || node.elements.some((e) => e.kind === "ArrayLiteral") ? null : `${capitalized(node.typeName)}[]`;
      case "Unary":
        return node.operator === "not" ? "Boolean" : this.typeOf(node.operand);
      case "Binary": {
        if (BOOLEAN_OPERATORS.has(node.operator)) return "Boolean";
        const type = commonType([this.typeOf(node.left), this.typeOf(node.right)]);
        return type === "Integer" || type === "Float" || (type === "String" && node.operator === "+") ? type : null;
      }
      case "Call":
        return this.typeOfCall(node.callee, node.args);
      case "Identifier":
        return this.typeOfVariable(node.name);
      default:
        return null;
    }
  }

  private typeOfVariable(name: string): string | null {
    const known = this.known.get(name);
    if (known !== undefined) return known;
    const values = this.assigned.get(name) ?? [];
    // Start from the assignments that do not read the variable, then check that `total = total + 1.5` agrees with them.
    this.known.set(name, null);
    const start = commonType(values.filter((v) => !readsVariable(v, name)).map((v) => this.typeOf(v)));
    this.known.set(name, start);
    const type = commonType(values.map((v) => this.typeOf(v)));
    this.known.set(name, type);
    return type;
  }

  private typeOfCall(callee: Expression, args: readonly Expression[]): string | null {
    if (callee.kind !== "Identifier") return null;
    const name = callee.name.toLowerCase();
    if (name === "dict") {
      const [value] = args;
      return value?.kind === "String" && DICTIONARY_TYPES.has(value.value.toLowerCase()) ? `${capitalized(value.value)} Dictionary` : null;
    }
    if (TYPED_READS.has(name)) {
      const type = args[2];
      return type?.kind === "String" && type.value.toLowerCase() === "jsonarray" ? "JsonArray" : null;
    }
    return CASTS.get(name) ?? FUNCTION_RETURN_TYPES.get(name) ?? null;
  }
}

/** Reads the type of any expression of the script, spelled as in `-meta.json`; null when it is not certain. `attributes`: the types of attributes by name. */
export function expressionTypes(program: Program, parameters: readonly MetaParameter[], attributes?: ReadonlyMap<string, string>): (node: Expression) => string | null {
  const reader = new TypeReader(program, parameters, attributes);
  return (node) => reader.typeOf(node);
}

/** The type every `return` of the script gives, spelled as in `-meta.json`; null when it is not certain. */
export function inferReturnType(program: Program, parameters: readonly MetaParameter[]): string | null {
  const reader = new TypeReader(program, parameters);
  const types: (string | null)[] = [];
  walk(program, (node) => {
    if (node.kind === "Return") types.push(node.value === null ? null : reader.typeOf(node.value));
  });
  return commonType(types);
}

const comparable = (type: string): string => type.toLowerCase().replace(/\s+/g, "");

/** The return type the metadata should declare: the code's type, or `declared` when the code is unclear, unfinished or already fits it. */
export function returnTypeFor(declared: string, parsed: ParseResult, parameters: readonly MetaParameter[]): string {
  if (parsed.diagnostics.some((d) => d.severity === "error")) return declared;
  const inferred = inferReturnType(parsed.program, parameters);
  if (inferred === null || comparable(inferred) === comparable(declared)) return declared;
  // `return 0;` in a Float library: a whole number does not show that the library stopped being Float.
  return inferred === "Integer" && comparable(declared) === "float" ? declared : inferred;
}
