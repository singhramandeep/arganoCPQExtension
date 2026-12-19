// Conversions between the pure feature results (offsets, plain paths) and LSP types.

import { fileURLToPath, pathToFileURL } from "node:url";
import { CompletionItemKind, DiagnosticSeverity, DiagnosticTag, InlayHintKind, InsertTextFormat, MarkupKind } from "vscode-languageserver/node";
import type { CompletionItem, Diagnostic as LspDiagnostic, InlayHint as LspInlayHint, Location as LspLocation, Range, SignatureHelp as LspSignatureHelp } from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import type { Diagnostic } from "../shared/diagnostics.ts";
import type { CompletionEntry, CompletionKind } from "../shared/features/completion.ts";
import type { InlayHint } from "../shared/features/inlay-hints.ts";
import type { Location } from "../shared/features/navigation.ts";
import type { SignatureHelp } from "../shared/features/signature-help.ts";

export function uriToPath(uri: string): string {
  return uri.startsWith("file:") ? fileURLToPath(uri) : uri;
}

export function pathToUri(path: string): string {
  return pathToFileURL(path).toString();
}

const SEVERITY: Record<Diagnostic["severity"], DiagnosticSeverity> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  information: DiagnosticSeverity.Information,
  hint: DiagnosticSeverity.Hint,
};

const COMPLETION_KIND: Record<CompletionKind, CompletionItemKind> = {
  function: CompletionItemKind.Function,
  variable: CompletionItemKind.Variable,
  keyword: CompletionItemKind.Keyword,
  library: CompletionItemKind.Module,
  constant: CompletionItemKind.Constant,
};

export function toRange(document: TextDocument, start: number, end: number): Range {
  return { start: document.positionAt(start), end: document.positionAt(end) };
}

export function toLspDiagnostic(document: TextDocument, d: Diagnostic): LspDiagnostic {
  const tags = d.tag === "unnecessary" ? [DiagnosticTag.Unnecessary] : d.tag === "deprecated" ? [DiagnosticTag.Deprecated] : undefined;
  return { range: toRange(document, d.start, d.end), severity: SEVERITY[d.severity], code: d.code, source: "bml", message: d.message, data: d.data, tags };
}

export function fromLspDiagnostic(d: LspDiagnostic): Diagnostic {
  const severity = (Object.entries(SEVERITY).find(([, value]) => value === d.severity)?.[0] ?? "warning") as Diagnostic["severity"];
  return { code: String(d.code ?? ""), severity, message: typeof d.message === "string" ? d.message : d.message.value, start: 0, end: 0, data: d.data as Record<string, string> | undefined };
}

export function toCompletionItem(entry: CompletionEntry): CompletionItem {
  const item: CompletionItem = { label: entry.label, kind: COMPLETION_KIND[entry.kind], detail: entry.detail };
  if (entry.documentation !== undefined) item.documentation = { kind: MarkupKind.Markdown, value: entry.documentation };
  if (entry.sortText !== undefined) item.sortText = entry.sortText;
  if (entry.insertText !== undefined) {
    item.insertText = entry.insertText;
    item.insertTextFormat = InsertTextFormat.Snippet;
  }
  return item;
}

export function toLspSignatureHelp(help: SignatureHelp): LspSignatureHelp {
  return {
    activeParameter: help.activeParameter,
    activeSignature: 0,
    signatures: help.signatures.map((s) => ({
      label: s.label,
      documentation: s.documentation === undefined ? undefined : { kind: MarkupKind.Markdown, value: s.documentation },
      parameters: s.parameters.map((label) => ({ label })),
    })),
  };
}

export function toLspInlayHint(document: TextDocument, hint: InlayHint): LspInlayHint {
  return { position: document.positionAt(hint.offset), label: hint.label, kind: InlayHintKind.Parameter, paddingRight: true };
}

/** `textOf` supplies the content of the file the location points into (needed to turn offsets into positions). */
export function toLspLocation(location: Location, textOf: (path: string) => string | undefined): LspLocation {
  const uri = pathToUri(location.path);
  const document = TextDocument.create(uri, "bml", 0, textOf(location.path) ?? "");
  return { uri, range: toRange(document, location.start, location.end) };
}
