// AST for BML. Every node carries source offsets [start, end) into the original text.

export interface Span {
  start: number;
  end: number;
}

export interface NumberLiteral extends Span {
  kind: "Number";
  value: number;
  raw: string;
}
export interface StringLiteral extends Span {
  kind: "String";
  value: string;
}
export interface BooleanLiteral extends Span {
  kind: "Boolean";
  value: boolean;
}
export interface NullLiteral extends Span {
  kind: "Null";
}
export interface Identifier extends Span {
  kind: "Identifier";
  name: string;
}
export interface MemberExpression extends Span {
  kind: "Member";
  object: Expression;
  property: Identifier;
}
export interface IndexExpression extends Span {
  kind: "Index";
  object: Expression;
  index: Expression;
}
export interface CallExpression extends Span {
  kind: "Call";
  callee: Expression;
  args: Expression[];
}
export interface UnaryExpression extends Span {
  kind: "Unary";
  operator: "not" | "-" | "+";
  operand: Expression;
}
export type BinaryOperator = "or" | "and" | "==" | "<>" | "<" | ">" | "<=" | ">=" | "+" | "-" | "*" | "/" | "%";
export interface BinaryExpression extends Span {
  kind: "Binary";
  operator: BinaryOperator;
  left: Expression;
  right: Expression;
}
/** `string[5]`, `string[n][m]` */
export interface ArrayAllocation extends Span {
  kind: "ArrayAlloc";
  typeName: string;
  dimensions: Expression[];
}
/** `String[]{...}`; nested `{...}` elements have `typeName: null`. */
export interface ArrayLiteral extends Span {
  kind: "ArrayLiteral";
  typeName: string | null;
  elements: Expression[];
}
export interface ErrorExpression extends Span {
  kind: "Error";
}

export type Expression =
  | NumberLiteral
  | StringLiteral
  | BooleanLiteral
  | NullLiteral
  | Identifier
  | MemberExpression
  | IndexExpression
  | CallExpression
  | UnaryExpression
  | BinaryExpression
  | ArrayAllocation
  | ArrayLiteral
  | ErrorExpression;

export interface AssignStatement extends Span {
  kind: "Assign";
  target: Expression;
  value: Expression;
}
export interface ExpressionStatement extends Span {
  kind: "ExpressionStatement";
  expression: Expression;
}
export interface PrintStatement extends Span {
  kind: "Print";
  expression: Expression;
}
export interface ReturnStatement extends Span {
  kind: "Return";
  value: Expression | null;
}
export interface BreakStatement extends Span {
  kind: "Break";
}
export interface ContinueStatement extends Span {
  kind: "Continue";
}
export interface EmptyStatement extends Span {
  kind: "Empty";
}
export interface BlockStatement extends Span {
  kind: "Block";
  body: Statement[];
}
export interface IfBranch {
  condition: Expression;
  body: BlockStatement;
}
export interface IfStatement extends Span {
  kind: "If";
  branches: IfBranch[];
  alternate: BlockStatement | null;
}
export interface ForStatement extends Span {
  kind: "For";
  variable: Identifier;
  iterable: Expression;
  body: BlockStatement;
}
export interface WhileStatement extends Span {
  kind: "While";
  condition: Expression;
  body: BlockStatement;
}

export type Statement =
  | AssignStatement
  | ExpressionStatement
  | PrintStatement
  | ReturnStatement
  | BreakStatement
  | ContinueStatement
  | EmptyStatement
  | BlockStatement
  | IfStatement
  | ForStatement
  | WhileStatement;

export interface Program extends Span {
  kind: "Program";
  body: Statement[];
}
