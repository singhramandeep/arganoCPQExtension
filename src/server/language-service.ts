// Offset-based language features for the scripts in the workspace index. No LSP types here.

import type { Catalog } from "../shared/catalog.ts";
import type { Diagnostic } from "../shared/diagnostics.ts";
import { diagnose } from "../shared/diagnostics-engine.ts";
import { incomingCallsFor, outgoingCallsFor, prepareCallHierarchyAt } from "../shared/features/call-hierarchy.ts";
import type { BmlCallHierarchyItem, BmlIncomingCall, BmlOutgoingCall } from "../shared/features/call-hierarchy.ts";
import { completionsAt } from "../shared/features/completion.ts";
import type { CompletionEntry } from "../shared/features/completion.ts";
import { documentLinksOf } from "../shared/features/document-links.ts";
import type { BmlDocumentLink } from "../shared/features/document-links.ts";
import { documentSymbolsOf } from "../shared/features/document-symbols.ts";
import type { BmlDocumentSymbol } from "../shared/features/document-symbols.ts";
import { foldingRangesOf } from "../shared/features/folding.ts";
import type { BmlFoldingRange } from "../shared/features/folding.ts";
import { hoverAt } from "../shared/features/hover.ts";
import { duplicateDeclarationEdit } from "../shared/duplicate-declaration-fix.ts";
import type { FixEdit } from "../shared/duplicate-declaration-fix.ts";
import { renameSecondEdits } from "../shared/duplicate-declaration-rename.ts";
import type { RenameSecondParams } from "../shared/duplicate-declaration-rename.ts";
import { ignoreEditFor } from "../shared/ignore-fix.ts";
import type { IgnoreEdit } from "../shared/ignore-fix.ts";
import { libraryUse } from "../shared/library-users.ts";
import type { LibraryUse, LibraryUseParams } from "../shared/library-users.ts";
import { skippedChecks } from "../shared/skipped-checks.ts";
import type { SkippedChecks } from "../shared/skipped-checks.ts";
import { inlayHintsIn } from "../shared/features/inlay-hints.ts";
import type { InlayHint } from "../shared/features/inlay-hints.ts";
import type { Hover } from "../shared/features/hover.ts";
import { definitionAt, highlightsAt, prepareRename, referencesAt, renameAt } from "../shared/features/navigation.ts";
import type { Location, RenameResult, RenameTarget } from "../shared/features/navigation.ts";
import { semanticTokensOf } from "../shared/features/semantic-tokens.ts";
import type { BmlSemanticToken } from "../shared/features/semantic-tokens.ts";
import { signatureHelpAt } from "../shared/features/signature-help.ts";
import type { SignatureHelp } from "../shared/features/signature-help.ts";
import { formatBml } from "../shared/formatter.ts";
import { DEFAULT_OPTIONS } from "../shared/options.ts";
import type { DiagnosticOptions } from "../shared/options.ts";
import { createScriptContext } from "../shared/script-context.ts";
import type { ScriptContext } from "../shared/script-context.ts";
import { WorkspaceIndex } from "../shared/workspace-index.ts";

export class LanguageService {
  readonly index = new WorkspaceIndex();
  options: DiagnosticOptions = DEFAULT_OPTIONS;
  private readonly catalog: Catalog;

  constructor(catalog: Catalog) {
    this.catalog = catalog;
  }

  private context(path: string): ScriptContext | undefined {
    return createScriptContext({ path, index: this.index, catalog: this.catalog, options: this.options });
  }

  diagnostics(path: string): Diagnostic[] {
    return diagnose({ path, index: this.index, catalog: this.catalog, options: this.options });
  }

  /** The Ignored warnings and Unverified variables of the environment in `folder`. */
  libraryUse(params: LibraryUseParams): LibraryUse {
    return libraryUse(this.index, params);
  }

  skippedChecks(folder: string): SkippedChecks {
    return skippedChecks({ folder, index: this.index, catalog: this.catalog, options: this.options });
  }

  completion(path: string, offset: number): CompletionEntry[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : completionsAt(ctx, offset);
  }

  hover(path: string, offset: number): Hover | null {
    const ctx = this.context(path);
    return ctx === undefined ? null : hoverAt(ctx, offset);
  }

  signatureHelp(path: string, offset: number): SignatureHelp | null {
    const ctx = this.context(path);
    return ctx === undefined ? null : signatureHelpAt(ctx, offset);
  }

  /** Parameter-name hints for the part of the script between `start` and `end`. */
  inlayHints(path: string, start: number, end: number): InlayHint[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : inlayHintsIn(ctx, start, end);
  }

  definition(path: string, offset: number): Location[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : definitionAt(ctx, offset);
  }

  references(path: string, offset: number, includeDeclaration: boolean): Location[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : referencesAt(ctx, offset, includeDeclaration);
  }

  prepareRename(path: string, offset: number): RenameTarget | null {
    const ctx = this.context(path);
    return ctx === undefined ? null : prepareRename(ctx, offset);
  }

  rename(path: string, offset: number, newName: string, metaText: string | null): RenameResult | string {
    const ctx = this.context(path);
    return ctx === undefined ? "Script not found." : renameAt(ctx, offset, newName, metaText);
  }

  /** The script's `-meta.json` path, or null when it is not in an environment folder. */
  metaPathOf(path: string): string | null {
    return this.index.entry(path)?.metaPath ?? null;
  }

  highlights(path: string, offset: number): { start: number; end: number }[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : highlightsAt(ctx, offset);
  }

  /** The edit that deletes the first of two declarations, when the rule found that safe for the current text. */
  duplicateDeclarationEdit(path: string, diagnostic: Pick<Diagnostic, "code" | "data">): FixEdit | null {
    const text = this.index.text(path);
    return text === undefined ? null : duplicateDeclarationEdit(text, diagnostic);
  }

  /** The edits that give the second of two declarations its own name, or why the name cannot be used. */
  renameSecondDeclaration(path: string, request: Omit<RenameSecondParams, "uri">): FixEdit[] | string {
    const ctx = this.context(path);
    return ctx === undefined ? "Script not found." : renameSecondEdits(ctx, request);
  }

  ignoreEdit(path: string, line: number, code: string): IgnoreEdit | null {
    const ctx = this.context(path);
    return ctx === undefined ? null : ignoreEditFor(ctx.source, ctx.parsed.comments, line, code);
  }

  /** The formatted text, or null when the document is already formatted (or cannot be formatted). */
  format(path: string): string | null {
    const text = this.index.text(path);
    if (text === undefined) return null;
    const formatted = formatBml(text);
    return formatted === text ? null : formatted;
  }

  documentLinks(path: string): BmlDocumentLink[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : documentLinksOf(ctx);
  }

  documentSymbols(path: string): BmlDocumentSymbol[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : documentSymbolsOf(ctx);
  }

  foldingRanges(path: string): BmlFoldingRange[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : foldingRangesOf(ctx);
  }

  semanticTokens(path: string): BmlSemanticToken[] {
    const ctx = this.context(path);
    return ctx === undefined ? [] : semanticTokensOf(ctx);
  }

  prepareCallHierarchy(path: string, offset: number): BmlCallHierarchyItem | null {
    const ctx = this.context(path);
    return ctx === undefined ? null : prepareCallHierarchyAt(ctx, offset);
  }

  incomingCalls(item: BmlCallHierarchyItem): BmlIncomingCall[] {
    return incomingCallsFor(this.index, item);
  }

  outgoingCalls(item: BmlCallHierarchyItem): BmlOutgoingCall[] {
    return outgoingCallsFor(this.index, item);
  }

  referenceCount(path: string): number | null {
    const entry = this.index.entry(path);
    return entry === undefined ? null : this.index.referencesTo(entry).length;
  }
}
