import type { Expression, Statement, Program } from "../../src/shared/ast.ts";

/** Compact S-expression rendering of the AST, used to assert parser structure in tests. */
export function sexpr(node: Program | Statement | Expression | null): string {
  if (node === null) return "-";
  switch (node.kind) {
    case "Program":
      return node.body.map(sexpr).join(" ");
    case "Number":
      return node.raw;
    case "String":
      return JSON.stringify(node.value);
    case "Boolean":
      return String(node.value);
    case "Null":
      return "null";
    case "Identifier":
      return node.name;
    case "Member":
      return `(. ${sexpr(node.object)} ${node.property.name})`;
    case "Index":
      return `(idx ${sexpr(node.object)} ${sexpr(node.index)})`;
    case "Call":
      return `(call ${[node.callee, ...node.args].map(sexpr).join(" ")})`;
    case "Unary":
      return `(${node.operator} ${sexpr(node.operand)})`;
    case "Binary":
      return `(${node.operator} ${sexpr(node.left)} ${sexpr(node.right)})`;
    case "ArrayAlloc":
      return `(alloc ${node.typeName} ${node.dimensions.map(sexpr).join(" ")})`.replace(/ \)$/, ")");
    case "ArrayLiteral":
      return `(array ${node.typeName ?? "-"} ${node.elements.map(sexpr).join(" ")})`.replace(/ \)$/, ")");
    case "Error":
      return "(error)";
    case "Assign":
      return `(= ${sexpr(node.target)} ${sexpr(node.value)})`;
    case "ExpressionStatement":
      return sexpr(node.expression);
    case "Print":
      return `(print ${sexpr(node.expression)})`;
    case "Return":
      return node.value === null ? "(return)" : `(return ${sexpr(node.value)})`;
    case "Break":
      return "(break)";
    case "Continue":
      return "(continue)";
    case "Empty":
      return "(empty)";
    case "Block":
      return `(block${node.body.map((s) => ` ${sexpr(s)}`).join("")})`;
    case "If": {
      const branches = node.branches.map((b) => `${sexpr(b.condition)} ${sexpr(b.body)}`).join(" ");
      return `(if ${branches}${node.alternate === null ? "" : ` (else ${sexpr(node.alternate)})`})`;
    }
    case "For":
      return `(for ${node.variable.name} ${sexpr(node.iterable)} ${sexpr(node.body)})`;
    case "While":
      return `(while ${sexpr(node.condition)} ${sexpr(node.body)})`;
  }
}
