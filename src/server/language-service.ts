// Offset-based language features for the scripts in the workspace index. No LSP types here.

import type { Catalog } from "../shared/catalog.ts";
import type { Diagnostic } from "../shared/diagnostics.ts";
import { diagnose } from "../shared/diagnostics-engine.ts";
import { completionsAt } from "../shared/features/completion.ts";
import type { CompletionEntry } from "../shared/features/completion.ts";
import { hoverAt } from "../shared/features/hover.ts";
import { inlayHintsIn } from "../shared/features/inlay-hints.ts";
import type { InlayHint } from "../shared/features/inlay-hints.ts";
import type { Hover } from "../shared/features/hover.ts";
import { definitionAt, prepareRename, referencesAt, renameAt } from "../shared/features/navigation.ts";
import type { Location, RenameTarget, TextEdit } from "../shared/features/navigation.ts";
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

  rename(path: string, offset: number, newName: string): TextEdit[] | string {
    const ctx = this.context(path);
    return ctx === undefined ? "Script not found." : renameAt(ctx, offset, newName);
  }

  /** The formatted text, or null when the document is already formatted (or cannot be formatted). */
  format(path: string): string | null {
    const text = this.index.text(path);
    if (text === undefined) return null;
    const formatted = formatBml(text);
    return formatted === text ? null : formatted;
  }
}
