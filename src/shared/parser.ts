// Tolerant recursive-descent parser for BML.
// Undocumented constructs (`&&`, `||`, `!=`, `!`, `else if`, `while`) are parsed so the tree stays
// intact and are reported with the diagnostic code "undocumented-syntax".

import type {
  BinaryOperator,
  BlockStatement,
  Expression,
  Identifier,
  Program,
  Statement,
} from "./ast.ts";
import type { Diagnostic } from "./diagnostics.ts";
import { lex, stringValue } from "./lexer.ts";
import type { Comment, Token } from "./lexer.ts";

export interface ParseResult {
  program: Program;
  tokens: Token[];
  comments: Comment[];
  diagnostics: Diagnostic[];
}

const TYPE_WORDS = new Set(["string", "integer", "float", "boolean", "date"]);
const COMPARISON = new Set(["==", "<>", "<", ">", "<=", ">=", "!="]);
export const MAX_PARSE_DEPTH = 256;

export function parse(source: string): ParseResult {
  const lexed = lex(source);
  const parser = new Parser(lexed.tokens, lexed.diagnostics);
  const program = parser.parseProgram();
  return { program, tokens: lexed.tokens, comments: lexed.comments, diagnostics: parser.diagnostics };
}

class Parser {
  readonly tokens: Token[];
  readonly diagnostics: Diagnostic[];
  private pos = 0;
  private depth = 0;

  constructor(tokens: Token[], diagnostics: Diagnostic[]) {
    this.tokens = tokens;
    this.diagnostics = diagnostics;
  }

  private withDepth<A, B>(fallback: () => A, run: () => B): A | B {
    if (this.depth >= MAX_PARSE_DEPTH) {
      const token = this.peek();
      this.syntaxError(`Nesting depth exceeds maximum (${MAX_PARSE_DEPTH})`, token);
      if (token.kind !== "eof") this.next();
      return fallback();
    }
    this.depth++;
    try {
      return run();
    } finally {
      this.depth--;
    }
  }

  // ---- token helpers -------------------------------------------------------------------------

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    const token = this.peek();
    if (token.kind !== "eof") this.pos++;
    return token;
  }

  private isPunct(token: Token, text: string): boolean {
    return token.kind === "punct" && token.text === text;
  }

  private isKeyword(token: Token, word: string): boolean {
    return token.kind === "ident" && token.text.toLowerCase() === word;
  }

  private atPunct(text: string, offset = 0): boolean {
    return this.isPunct(this.peek(offset), text);
  }

  private atKeyword(word: string, offset = 0): boolean {
    return this.isKeyword(this.peek(offset), word);
  }

  private previousEnd(): number {
    return this.pos > 0 ? this.tokens[this.pos - 1].end : 0;
  }

  private report(code: string, severity: Diagnostic["severity"], message: string, start: number, end: number): void {
    const duplicate = this.diagnostics.some((d) => d.start === start && d.code === code && d.message === message);
    if (!duplicate) this.diagnostics.push({ code, severity, message, start, end });
  }

  private syntaxError(message: string, at: Token): void {
    this.report("syntax", "error", message, at.start, Math.max(at.end, at.start + 1));
  }

  private undocumented(what: string, hint: string, token: Token): void {
    this.report("undocumented-syntax", "warning", `'${what}' is not documented BML${hint}`, token.start, token.end);
  }

  private expectPunct(text: string): Token {
    if (this.atPunct(text)) return this.next();
    const at = this.peek();
    this.syntaxError(`Expected '${text}'`, at);
    return { kind: "punct", text, start: at.start, end: at.start };
  }

  private expectSemicolon(): void {
    if (this.atPunct(";")) {
      this.next();
      return;
    }
    const last = this.tokens[Math.max(this.pos - 1, 0)];
    this.report("syntax", "error", "Expected ';'", last.end, last.end + 1);
  }

  // ---- statements ----------------------------------------------------------------------------

  parseProgram(): Program {
    const body: Statement[] = [];
    while (this.peek().kind !== "eof") {
      if (this.atPunct("}")) {
        this.syntaxError("Unexpected '}'", this.next());
        continue;
      }
      body.push(this.parseStatementGuarded());
    }
    const end = this.tokens[this.tokens.length - 1].end;
    return { kind: "Program", start: 0, end, body };
  }

  /** Parses one statement and guarantees progress so malformed input cannot loop forever. */
  private parseStatementGuarded(): Statement {
    const before = this.pos;
    const statement = this.parseStatement();
    if (this.pos === before) this.next();
    return statement;
  }

  private parseStatement(): Statement {
    const token = this.peek();
    if (this.isPunct(token, ";")) return { kind: "Empty", start: token.start, end: this.next().end };
    if (this.isPunct(token, "{")) return this.parseBlock();
    if (token.kind === "ident") {
      const lower = token.text.toLowerCase();
      if (lower === "if") return this.parseIf();
      if (lower === "for") return this.parseFor();
      if (lower === "while") return this.parseWhile();
      if (lower === "return") return this.parseReturn();
      if (lower === "print") return this.parsePrint();
      if (lower === "break" || lower === "continue") return this.parseLoopControl(lower);
      if (lower === "elif" || lower === "else") {
        this.syntaxError(`Unexpected '${token.text}'`, this.next());
        return { kind: "Empty", start: token.start, end: token.end };
      }
    }
    return this.parseSimpleStatement();
  }

  private parseBlock(): BlockStatement {
    return this.withDepth(
      () => ({ kind: "Block", start: this.previousEnd(), end: this.previousEnd(), body: [] }),
      () => {
        const open = this.expectPunct("{");
        const body: Statement[] = [];
        while (this.peek().kind !== "eof" && !this.atPunct("}")) body.push(this.parseStatementGuarded());
        const close = this.expectPunct("}");
        return { kind: "Block", start: open.start, end: Math.max(close.end, open.end), body };
      },
    );
  }

  /** A block, or a single statement wrapped as a block (braceless bodies are tolerated). */
  private parseBody(): BlockStatement {
    if (this.atPunct("{")) return this.parseBlock();
    const statement = this.parseStatementGuarded();
    return { kind: "Block", start: statement.start, end: statement.end, body: [statement] };
  }

  private parseCondition(): Expression {
    this.expectPunct("(");
    const condition = this.parseExpression();
    this.expectPunct(")");
    return condition;
  }

  private parseIf(): Statement {
    return this.withDepth(
      () => ({ kind: "Empty", start: this.previousEnd(), end: this.previousEnd() }),
      () => {
        const start = this.next().start;
        const branches = [{ condition: this.parseCondition(), body: this.parseBody() }];
        let alternate: BlockStatement | null = null;
        for (;;) {
          if (this.atKeyword("elif")) {
            this.next();
            branches.push({ condition: this.parseCondition(), body: this.parseBody() });
          } else if (this.atKeyword("else") && this.atKeyword("if", 1)) {
            this.undocumented("else if", "; use 'elif'", this.next());
            this.next();
            branches.push({ condition: this.parseCondition(), body: this.parseBody() });
          } else if (this.atKeyword("else")) {
            this.next();
            alternate = this.parseBody();
            break;
          } else {
            break;
          }
        }
        return { kind: "If", start, end: this.previousEnd(), branches, alternate };
      },
    );
  }

  private parseFor(): Statement {
    return this.withDepth(
      () => ({ kind: "Empty", start: this.previousEnd(), end: this.previousEnd() }),
      () => {
        const start = this.next().start;
        const variable = this.parseIdentifier("loop variable");
        if (this.atKeyword("in")) this.next();
        else this.syntaxError("Expected 'in'", this.peek());
        const iterable = this.parseExpression();
        const body = this.parseBody();
        return { kind: "For", start, end: this.previousEnd(), variable, iterable, body };
      },
    );
  }

  private parseWhile(): Statement {
    return this.withDepth(
      () => ({ kind: "Empty", start: this.previousEnd(), end: this.previousEnd() }),
      () => {
        const keyword = this.next();
        this.undocumented("while", "; BML has no while loop, use 'for ... in'", keyword);
        const condition = this.parseCondition();
        const body = this.parseBody();
        return { kind: "While", start: keyword.start, end: this.previousEnd(), condition, body };
      },
    );
  }

  private parseReturn(): Statement {
    const start = this.next().start;
    const value = this.atPunct(";") || this.atPunct("}") || this.peek().kind === "eof" ? null : this.parseExpression();
    this.expectSemicolon();
    return { kind: "Return", start, end: this.previousEnd(), value };
  }

  private parsePrint(): Statement {
    const start = this.next().start;
    const expression = this.parseExpression();
    this.expectSemicolon();
    return { kind: "Print", start, end: this.previousEnd(), expression };
  }

  private parseLoopControl(word: string): Statement {
    const start = this.next().start;
    this.expectSemicolon();
    return { kind: word === "break" ? "Break" : "Continue", start, end: this.previousEnd() };
  }

  private parseSimpleStatement(): Statement {
    const start = this.peek().start;
    const expression = this.parseExpression();
    let statement: Statement;
    if (this.atPunct("=")) {
      this.next();
      const value = this.parseExpression();
      statement = { kind: "Assign", start, end: value.end, target: expression, value };
    } else {
      statement = { kind: "ExpressionStatement", start, end: expression.end, expression };
    }
    this.expectSemicolon();
    return { ...statement, end: Math.max(statement.end, this.previousEnd()) };
  }

  private parseIdentifier(what: string): Identifier {
    const token = this.peek();
    if (token.kind !== "ident") {
      this.syntaxError(`Expected ${what}`, token);
      return { kind: "Identifier", name: "", start: token.start, end: token.start };
    }
    this.next();
    return { kind: "Identifier", name: token.text, start: token.start, end: token.end };
  }

  // ---- expressions ---------------------------------------------------------------------------

  parseExpression(): Expression {
    return this.parseOr();
  }

  private binary(operator: BinaryOperator, left: Expression, right: Expression): Expression {
    return { kind: "Binary", operator, left, right, start: left.start, end: right.end };
  }

  private parseOr(): Expression {
    let left = this.parseAnd();
    for (;;) {
      const token = this.peek();
      if (this.isKeyword(token, "or")) this.next();
      else if (this.isPunct(token, "||")) {
        this.undocumented("||", "; use 'or'", this.next());
      } else return left;
      left = this.binary("or", left, this.parseAnd());
    }
  }

  private parseAnd(): Expression {
    let left = this.parseNot();
    for (;;) {
      const token = this.peek();
      if (this.isKeyword(token, "and")) this.next();
      else if (this.isPunct(token, "&&")) {
        this.undocumented("&&", "; use 'and'", this.next());
      } else return left;
      left = this.binary("and", left, this.parseNot());
    }
  }

  private parseNot(): Expression {
    const token = this.peek();
    const isNot = this.isKeyword(token, "not");
    if (!isNot && !this.isPunct(token, "!")) return this.parseComparison();
    return this.withDepth(
      () => ({ kind: "Error", start: token.start, end: token.end }),
      () => {
        this.next();
        if (!isNot) this.undocumented("!", "; use 'not'", token);
        const operand = this.parseNot();
        return { kind: "Unary", operator: "not", operand, start: token.start, end: operand.end };
      },
    );
  }

  private parseComparison(): Expression {
    let left = this.parseAdditive();
    while (this.peek().kind === "punct" && COMPARISON.has(this.peek().text)) {
      const token = this.next();
      if (token.text === "!=") this.undocumented("!=", "; use '<>'", token);
      const operator = (token.text === "!=" ? "<>" : token.text) as BinaryOperator;
      left = this.binary(operator, left, this.parseAdditive());
    }
    return left;
  }

  private parseAdditive(): Expression {
    let left = this.parseMultiplicative();
    while (this.atPunct("+") || this.atPunct("-")) {
      const operator = this.next().text as BinaryOperator;
      left = this.binary(operator, left, this.parseMultiplicative());
    }
    return left;
  }

  private parseMultiplicative(): Expression {
    let left = this.parseUnary();
    while (this.atPunct("*") || this.atPunct("/") || this.atPunct("%")) {
      const operator = this.next().text as BinaryOperator;
      left = this.binary(operator, left, this.parseUnary());
    }
    return left;
  }

  private parseUnary(): Expression {
    const token = this.peek();
    if (this.isPunct(token, "-") || this.isPunct(token, "+")) {
      return this.withDepth(
        () => ({ kind: "Error", start: token.start, end: token.end }),
        () => {
          this.next();
          const operand = this.parseUnary();
          return { kind: "Unary", operator: token.text as "-" | "+", operand, start: token.start, end: operand.end };
        },
      );
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expression {
    let expr = this.parsePrimary();
    for (;;) {
      if (this.atPunct("(")) {
        expr = this.parseCall(expr);
      } else if (this.atPunct(".")) {
        this.next();
        const property = this.parseIdentifier("property name");
        expr = { kind: "Member", object: expr, property, start: expr.start, end: property.end };
      } else if (this.atPunct("[")) {
        const bracket = this.peek();
        expr = this.withDepth(
          () => ({ kind: "Error", start: bracket.start, end: bracket.end }),
          () => {
            this.next();
            const index = this.parseExpression();
            const close = this.expectPunct("]");
            return { kind: "Index", object: expr, index, start: expr.start, end: close.end };
          },
        );
      } else {
        return expr;
      }
    }
  }

  private parseCall(callee: Expression): Expression {
    return this.withDepth(
      () => ({ kind: "Error", start: callee.start, end: callee.end }),
      () => {
        const isParameterMapCall = callee.kind === "Identifier" && callee.name.toLowerCase() === "makeurlparam";
        this.next();
        const args: Expression[] = [];
        while (this.peek().kind !== "eof" && !this.atPunct(")")) {
          const before = this.pos;
          args.push(isParameterMapCall && this.atPunct("{") ? this.parseParameterMap() : this.parseExpression());
          if (this.atPunct(",")) this.next();
          else break;
          if (this.pos === before) break;
        }
        const close = this.expectPunct(")");
        return { kind: "Call", callee, args, start: callee.start, end: close.end };
      },
    );
  }

  /** `{'name': value, ...}` of `makeurlparam`. Only the values are kept: the names are plain text. */
  private parseParameterMap(): Expression {
    const { start } = this.next();
    const elements: Expression[] = [];
    while (this.peek().kind !== "eof" && !this.atPunct("}")) {
      if (this.peek().kind === "string" && this.atPunct(":", 1)) {
        this.next();
        this.next();
      } else this.syntaxError("Expected a name in single quotes and ':'", this.peek());
      elements.push(this.parseExpression());
      if (!this.atPunct(",")) break;
      this.next();
    }
    return { kind: "ArrayLiteral", typeName: null, elements, start, end: this.expectPunct("}").end };
  }

  private parsePrimary(): Expression {
    const token = this.peek();
    if (token.kind === "number") {
      this.next();
      return { kind: "Number", value: Number(token.text), raw: token.text, start: token.start, end: token.end };
    }
    if (token.kind === "string") {
      this.next();
      return { kind: "String", value: stringValue(token), start: token.start, end: token.end };
    }
    if (this.isPunct(token, "(")) return this.parseParenthesized();
    if (this.isPunct(token, "{")) return this.parseBraceList(null, token.start);
    if (token.kind === "ident") return this.parseWord(token);
    this.syntaxError("Expected expression", token);
    return { kind: "Error", start: token.start, end: token.start };
  }

  private parseParenthesized(): Expression {
    const open = this.peek();
    return this.withDepth(
      () => ({ kind: "Error", start: open.start, end: open.end }),
      () => {
        this.next();
        const inner = this.parseExpression();
        this.expectPunct(")");
        return inner;
      },
    );
  }

  private parseWord(token: Token): Expression {
    const lower = token.text.toLowerCase();
    if (lower === "true" || lower === "false") {
      this.next();
      return { kind: "Boolean", value: lower === "true", start: token.start, end: token.end };
    }
    if (lower === "null") {
      this.next();
      return { kind: "Null", start: token.start, end: token.end };
    }
    if (TYPE_WORDS.has(lower) && this.atPunct("[", 1)) return this.parseTypedArray(token);
    this.next();
    return { kind: "Identifier", name: token.text, start: token.start, end: token.end };
  }

  /** `string[5]`, `string[n][m]`, `string[]` (empty, grown with append), `String[]{...}`, `String[][]{{...}}`. */
  private parseTypedArray(typeToken: Token): Expression {
    return this.withDepth(
      () => ({ kind: "Error", start: typeToken.start, end: typeToken.end }),
      () => {
        this.next();
        const dimensions: Expression[] = [];
        let emptyBrackets = 0;
        while (this.atPunct("[")) {
          this.next();
          if (this.atPunct("]")) emptyBrackets++;
          else dimensions.push(this.parseExpression());
          this.expectPunct("]");
        }
        if (emptyBrackets > 0 && this.atPunct("{")) return this.parseBraceList(typeToken.text, typeToken.start);
        return { kind: "ArrayAlloc", typeName: typeToken.text, dimensions, start: typeToken.start, end: this.previousEnd() };
      },
    );
  }

  private parseBraceList(typeName: string | null, start: number): Expression {
    return this.withDepth(
      () => ({ kind: "Error", start, end: this.previousEnd() }),
      () => {
        this.expectPunct("{");
        const elements: Expression[] = [];
        while (this.peek().kind !== "eof" && !this.atPunct("}")) {
          const before = this.pos;
          elements.push(this.parseExpression());
          if (this.atPunct(",")) this.next();
          else break;
          if (this.pos === before) break;
        }
        const close = this.expectPunct("}");
        return { kind: "ArrayLiteral", typeName, elements, start, end: close.end };
      },
    );
  }
}
