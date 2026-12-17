# Spec: Return String Diagnostics, Semantic Coloring, Keyword & Local Variable Hover, and AI Docs

## Problem Statement

When BML developers or AI assistants write Commerce scripts that build a **Return string** (`1~<attr>~<value>|` for a **Header attribute**, or `<docNum>~<attr>~<value>|` / `l._document_number` for a **Line attribute**), several silent mistakes go undetected:

1. Putting a **Line attribute** after `1~` (main doc) or a **Header attribute** at line level does not trigger a CPQ runtime or validation error, so the script silently fails to update the intended attribute.
2. Referencing a nonexistent attribute name in a **Return string** (for example, one hallucinated by an AI assistant or mistyped by a developer) fails silently at runtime.
3. Setting the same attribute twice in the same sequential code flow (outside mutually exclusive `if`/`elif`/`else` branches) silently drops the earlier value because only the last occurrence takes effect.
4. In the editor, attribute names inside **Return strings** are colored as plain string literals, keywords (`if`, `else`, `return`, etc.) are not visually separated from local variables and commerce attributes, hovering a keyword shows nothing, and hovering a local variable displays `(variable)` instead of `(local variable)`.

## Solution

Add static analysis, semantic highlighting, hover tooltips, and **Bundled AI knowledge** updates for Commerce **Return strings**, keywords, and local variables:

- Parse **Return string** attribute assignments from both `sbappend(...)` (single-arg and multi-arg with `<var>._document_number`) and `+` string concatenation.
- Report warnings for scope mismatches, nonexistent attributes (when `attributes.json` is present for the **Environment**), and duplicate assignments to the same `(scope, attributeName)` in the same sequential flow.
- Emit semantic tokens that distinguish keywords, local variables, system variables, **Line attributes** on `<loopVar>.<attr>`, and attribute names inside **Return strings**.
- Update hover tooltips to label local variables as `(local variable)`, show concise `(keyword)` descriptions on BML keywords, and show the commerce attribute tooltip when hovering an attribute name inside a **Return string**.
- Document the **Return string** scope rules and last-write-wins behavior in the **Bundled AI knowledge** so AI assistants avoid and catch these mistakes.

## User Stories

1. As a BML developer, I want a warning when I place a **Line attribute** after `1~` in a **Return string**, so that I catch silent main-doc scope mistakes before publishing.
2. As a BML developer, I want a warning when I place a **Header attribute** after a line document number (`2~`, `3~`, or `<loopVar>._document_number`), so that I catch silent sub-doc scope mistakes before publishing.
3. As a BML developer, I want scope-mismatch warnings to run only when the attribute's scope is known from `attributes.json` or the **Meta file**, so that unknown custom names do not produce false positives.
4. As a BML developer, I want **Return string** checks to work on `sbappend(retVal, "1~attr~" + val + "|")`, so that standard **String builder** code is validated.
5. As a BML developer, I want **Return string** checks to work on multi-argument `sbappend(retVal, l._document_number, "~attr~" + val + "|")`, so that line-loop **String builder** code is validated.
6. As a BML developer, I want **Return string** checks to work on `+` string concatenation (`retVal = retVal + "1~attr~" + val + "|"`), so that legacy concatenation code is validated.
7. As a BML developer, I want a warning when a **Return string** references an attribute name that does not exist in the **Environment**'s `attributes.json` or **Meta file**, so that typos and AI-hallucinated attribute names are caught immediately.
8. As a BML developer, I want the nonexistent-attribute warning to run only when `attributes.json` is present for the **Environment**, so that offline workspaces without fetched attributes are not flooded with false positives.
9. As a BML developer, I want a warning when the same attribute is set twice in the same sequential code flow, so that I catch accidental overwrites where only the last occurrence takes effect.
10. As a BML developer, I want the duplicate-set warning to highlight the earlier (overwritten) occurrence and explain that a later assignment in the same flow overrides it, so that I know which line is dead.
11. As a BML developer, I want setting the same attribute in separate `if`, `elif`, and `else` branches to not trigger a duplicate-set warning, so that conditional assignments remain clean.
12. As a BML developer, I want duplicate-set tracking to separate **Header attribute** (`1~`) sets from **Line attribute** sets, so that two attributes with the same name in different scopes do not collide.
13. As a BML developer, I want attribute names inside **Return strings** to be colored as commerce attributes rather than plain string text, so that I can visually scan which attributes a script writes.
14. As a BML developer, I want **Line attributes** accessed via `<loopVar>.<attr>` to be colored as commerce attributes, so that line attribute reads stand out from local variables.
15. As a BML developer, I want BML keywords (`if`, `elif`, `else`, `for`, `in`, `return`, `break`, `continue`, `and`, `or`, `not`, `print`) to be emitted as keyword semantic tokens, so that my color theme separates keywords from local variables and commerce attributes.
16. As a BML developer, I want local variables to be emitted as variable semantic tokens while `_system_*` variables remain read-only default-library tokens, so that local variables, system variables, parameters, and commerce attributes are visually distinct.
17. As a BML developer, I want hovering a local variable to display `(local variable) <name>` instead of `(variable) <name>`, so that I can immediately tell it is not a parameter, **Header attribute**, **Line attribute**, or system variable.
18. As a BML developer, I want hovering a BML keyword (`return`, `if`, `else`, `for`, etc.) to show `(keyword) <word>` with a concise one-line BML description, so that I have quick inline reference while reading scripts.
19. As a BML developer, I want hovering an attribute name inside a **Return string** to show the same **Header attribute** or **Line attribute** tooltip as hovering it in code, so that I can inspect its type, label, and usages without leaving the line.
20. As a BML developer using an AI assistant, I want the **Bundled AI knowledge** to document that `1~` is for **Header attributes** only, `2+` / `<loopVar>._document_number` is for **Line attributes** only, and duplicate sets in the same flow are last-write-wins, so that AI-generated BML follows these rules and AI code reviews catch violations.

## Implementation Decisions

- **Shared Return-string extractor module**: introduce a dedicated shared module that scans a parsed BML program and source text for **Return string** attribute writes and returns structured spans `(scope: "header" | "line", attributeName, nameStart, nameEnd, statementNode)`. This single extractor feeds diagnostics, semantic tokens, and hover so all three agree on exact character offsets and supported forms.
- **Supported Return-string forms**:
  - Single string literal starting with `"1~<attr>~"` (Header) or `"<n>~<attr>~"` where `<n>` is an integer `>= 2` (Line), whether passed to `sbappend(...)` or concatenated with `+`.
  - Multi-argument `sbappend` where an argument is `<var>._document_number` (or a numeric literal `>= 2`) followed by a string literal starting with `"~<attr>~"`.
- **Return-string diagnostic rule**: add a new rule registered in the diagnostics engine that emits warnings (never errors) for:
  - Scope mismatch: attribute is known in the opposite scope (via `attributes.json` or **Meta file**) and not in the target scope.
  - Nonexistent attribute: `attributes.json` is loaded for the **Environment** and the attribute is absent from both `attributes.json` and the **Meta file**.
  - Duplicate set in the same flow: walk each sequential statement list independently; when the same `(scope, attributeName)` appears more than once in the same block, warn on the earlier occurrence. Do not merge mutually exclusive `if`/`elif`/`else` branches as duplicates.
- **Semantic tokens expansion**: extend the semantic token legend and encoder to include `keyword` and local `variable` tokens alongside existing `parameter`, `system` (`variable.readonly.defaultLibrary`), `attribute` (`property`), and `deprecatedFunction`. Emit `property` tokens for `<loopVar>.<attr>` member accesses and for attribute-name spans inside **Return strings**, and emit `keyword` tokens from the lexer's keyword tokens.
- **Hover updates**:
  - Change the local variable hover label from `(variable)` to `(local variable)`.
  - Add keyword hover lookup (covering all BML keywords) returning `(keyword) <word>` plus a concise one-line description.
  - Check **Return string** attribute spans in hover resolution (similar to BMQL string hover) and delegate to the existing commerce attribute hover formatter with the inferred scope (`mainDocAttributes` for Header, `subDocAttributes` for Line).
- **Bundled AI knowledge**: update the AI instructions and relevant commerce/return-string topic guides to explicitly state the `1~` vs line-doc-number rule and the last-write-wins rule for duplicate attribute sets.
- **Domain glossary**: **Return string** is already added to `GLOSSARY.md`; use canonical glossary terms (`Header attribute`, `Line attribute`, `Return string`, `String builder`, `Meta file`, `Environment`) consistently in diagnostic messages and docs.

## Testing Decisions

- **What makes a good test**: test external behavior through the existing top-level seams using realistic BML snippets and fixture **Environment** metadata, asserting on diagnostic codes/severities/ranges, semantic token spans/types, hover Markdown output, and AI doc content — without coupling tests to internal AST walker or extractor helper internals.
- **Modules and seams tested**:
  1. **Diagnostics (`diagnose`)**: verify scope-mismatch warnings, nonexistent-attribute warnings (with and without `attributes.json`), duplicate-set warnings in sequential blocks, and no false positives across `if`/`elif`/`else` branches or across Header vs Line scopes.
  2. **Semantic tokens (`semanticTokensOf`)**: verify token types and character spans for **Return string** attribute names, `<loopVar>.<attr>` **Line attributes**, keywords, local variables, parameters, and `_system_*` variables.
  3. **Hover (`hoverAt`)**: verify `(local variable)` label, `(keyword)` tooltips, and attribute tooltips when hovering inside **Return strings**.
  4. **Bundled AI knowledge**: verify the offline AI rules and topic guides contain the **Return string** scope and last-write-wins guidance.
- **Prior art**: follow the existing test patterns in the shared diagnostics engine tests, attribute hover tests, commerce attributes / editor features LSP tests, and AI knowledge tests.

## Out of Scope

- Quick-fix code actions for rewriting mismatched or duplicate **Return string** entries.
- Tracking dynamic attribute names constructed at runtime via variables (e.g. `"1~" + attrVar + "~"`).
- Cross-function dataflow analysis for duplicate **Return string** sets across helper library calls.
- Custom VS Code color theme overrides (coloring relies on standard semantic token types respected by the user's active theme).

## Further Notes

- All three new **Return string** diagnostics are warnings so they never block publishing or create noise on edge-case dynamic scripts.
- Respect `AGENTS.md` finishing steps (README, patch version bump + CHANGELOG, `npm test`, `/code-review` against `origin/main`, packaging and VS Code deploy) when implementing.
