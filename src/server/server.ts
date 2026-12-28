// Language server entry point: wires the language service to the LSP connection.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CodeActionKind,
  DidChangeConfigurationNotification,
  ErrorCodes,
  FoldingRangeKind,
  ProposedFeatures,
  ResponseError,
  SymbolKind,
  TextDocumentSyncKind,
  TextDocuments,
  createConnection,
} from "vscode-languageserver/node";
import type { CallHierarchyItem, CodeAction, Diagnostic as LspDiagnostic, DocumentSymbol, InitializeParams, InitializeResult, Range, SymbolInformation } from "vscode-languageserver/node";
import { ACTIVE_EDITOR_NOTIFICATION, workspaceSymbols } from "../shared/features/workspace-symbols.ts";
import type { WorkspaceSymbolItem, WorkspaceSymbolKind } from "../shared/features/workspace-symbols.ts";
import { TextDocument } from "vscode-languageserver-textdocument";
import { createCatalog } from "../shared/catalog.ts";
import type { RawCatalog } from "../shared/catalog.ts";
import type { BmlCallHierarchyItem } from "../shared/features/call-hierarchy.ts";
import { SEMANTIC_TOKEN_MODIFIERS, SEMANTIC_TOKEN_TYPES, semanticTokenEncoding } from "../shared/features/semantic-tokens.ts";
import { NOT_RENAMABLE_MESSAGE } from "../shared/features/navigation.ts";
import { parseCustomers } from "../shared/environments.ts";
import { readDiagnosticOptions } from "../shared/options.ts";
import { COUNT_SERVER_SCRIPTS_SETTING } from "../shared/server-scripts.ts";
import { isJudgedText } from "../shared/duplicate-declaration-fix.ts";
import { RENAME_SECOND_COMMAND, RENAME_SECOND_REQUEST } from "../shared/duplicate-declaration-rename.ts";
import type { RenameSecondArg, RenameSecondParams } from "../shared/duplicate-declaration-rename.ts";
import { LIBRARY_USE_REQUEST } from "../shared/library-users.ts";
import type { LibraryUseParams } from "../shared/library-users.ts";
import { SKIPPED_CHECKS_REQUEST } from "../shared/skipped-checks.ts";
import type { SkippedChecksParams } from "../shared/skipped-checks.ts";
import { quickFixesFor } from "../shared/quick-fixes.ts";
import { fromLspDiagnostic, pathToUri, toCompletionItem, toLspDiagnostic, toLspInlayHint, toLspLocation, toLspSignatureHelp, toRange, uriToPath } from "./convert.ts";
import { LanguageService } from "./language-service.ts";
import { WorkspaceLoader } from "./workspace-loader.ts";
import { isBmlPath } from "../shared/file-kinds.ts";

interface InitializationOptions {
  resourcesPath: string;
}

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
let service: LanguageService;
let loader: WorkspaceLoader;
/** Resolves when the settings are read: until then it is not known which commerce processes are selected. */
let settingsRead: Promise<void> = Promise.resolve();
let validateTimer: ReturnType<typeof setTimeout> | undefined;

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function createService(resourcesPath: string): LanguageService {
  const observed = readJson<Record<string, { min: number; max: number; count: number }>>(join(resourcesPath, "arity-observed.json"));
  return new LanguageService(createCatalog(readJson<RawCatalog>(join(resourcesPath, "catalog.json")), observed));
}

/** Only files: the CPQ version beside a copy in Show Changes, and a search result, are not checked. */
function isBml(uri: string): boolean {
  return uri.startsWith("file:") && isBmlPath(uri);
}

function validate(document: TextDocument): void {
  if (!isBml(document.uri)) return;
  try {
    const diagnostics = service.diagnostics(uriToPath(document.uri)).map((d) => toLspDiagnostic(document, d));
    void connection.sendDiagnostics({ uri: document.uri, diagnostics });
  } catch (error) {
    connection.console.error(`Diagnostics failed for ${document.uri}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Library scripts depend on each other, so a change anywhere re-checks every open script. */
function scheduleValidation(): void {
  if (validateTimer !== undefined) clearTimeout(validateTimer);
  validateTimer = setTimeout(() => documents.all().forEach(validate), 200);
}

async function refreshSettings(): Promise<void> {
  try {
    service.options = readDiagnosticOptions(await connection.workspace.getConfiguration("argano.bml.diagnostics"));
    service.index.countServerScripts = (await connection.workspace.getConfiguration(COUNT_SERVER_SCRIPTS_SETTING)) !== false;
    loader.setCustomers(parseCustomers((await connection.workspace.getConfiguration("argano.bml.customers")) ?? undefined).customers);
  } catch (error) {
    connection.console.error(`Could not read settings: ${error instanceof Error ? error.message : String(error)}`);
  }
  scheduleValidation();
}

connection.onInitialize((params: InitializeParams): InitializeResult => {
  const options = params.initializationOptions as InitializationOptions;
  service = createService(options.resourcesPath);
  loader = new WorkspaceLoader(service.index, (path, error) => connection.console.error(`Could not read ${path}: ${String(error)}`));
  const folders = (params.workspaceFolders ?? []).map((f) => uriToPath(f.uri));
  loader.scan(folders);
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: { triggerCharacters: [".", " ", ",", '"', "~"], resolveProvider: false },
      hoverProvider: true,
      signatureHelpProvider: { triggerCharacters: ["(", ","] },
      definitionProvider: true,
      referencesProvider: true,
      renameProvider: { prepareProvider: true },
      documentHighlightProvider: true,
      documentFormattingProvider: true,
      inlayHintProvider: true,
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      documentLinkProvider: { resolveProvider: false },
      foldingRangeProvider: true,
      callHierarchyProvider: true,
      codeLensProvider: { resolveProvider: false },
      semanticTokensProvider: {
        legend: { tokenTypes: [...SEMANTIC_TOKEN_TYPES], tokenModifiers: [...SEMANTIC_TOKEN_MODIFIERS] },
        full: true,
      },
      codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] },
    },
  };
});

connection.onInitialized(() => {
  void connection.client.register(DidChangeConfigurationNotification.type, undefined);
  settingsRead = refreshSettings();
});

documents.onDidChangeContent((event) => {
  if (!isBml(event.document.uri)) return;
  service.index.upsertFile(uriToPath(event.document.uri), event.document.getText());
  scheduleValidation();
});

documents.onDidClose((event) => {
  void connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
  // The index held the editor's text while it was open. Closing without saving discards that text,
  // so read the file from disk again; otherwise other scripts keep resolving against it (REVIEW.md B8).
  if (isBml(event.document.uri) && event.document.uri.startsWith("file:")) {
    loader.reload(uriToPath(event.document.uri));
    scheduleValidation();
  }
});

connection.onDidChangeConfiguration(() => {
  settingsRead = refreshSettings();
});

connection.onDidChangeWatchedFiles((event) => {
  const changed = event.changes
    .map((change) => ({ uri: change.uri, path: uriToPath(change.uri) }))
    .filter(({ uri, path }) => !(isBmlPath(path) && documents.get(uri) !== undefined)); // the open editor is the truth
  loader.reload(...changed.map(({ path }) => path));
  scheduleValidation();
});

/** Runs a language feature for an open document. A script of an unselected commerce process gets none. */
function withDocument<T>(uri: string, fallback: T, run: (document: TextDocument, path: string) => T): T {
  const document = documents.get(uri);
  if (document === undefined) return fallback;
  const path = uriToPath(uri);
  return service.index.isUnselected(path) ? fallback : run(document, path);
}

connection.onCompletion((params) =>
  withDocument(params.textDocument.uri, [], (document, path) => service.completion(path, document.offsetAt(params.position)).map(toCompletionItem)),
);

connection.languages.inlayHint.on((params) =>
  withDocument(params.textDocument.uri, [], (document, path) =>
    service.inlayHints(path, document.offsetAt(params.range.start), document.offsetAt(params.range.end)).map((hint) => toLspInlayHint(document, hint)),
  ),
);

connection.onHover((params) =>
  withDocument(params.textDocument.uri, null, (document, path) => {
    const hover = service.hover(path, document.offsetAt(params.position));
    return hover === null ? null : { contents: { kind: "markdown", value: hover.markdown }, range: toRange(document, hover.start, hover.end) };
  }),
);

connection.onSignatureHelp((params) =>
  withDocument(params.textDocument.uri, null, (document, path) => {
    const help = service.signatureHelp(path, document.offsetAt(params.position));
    return help === null ? null : toLspSignatureHelp(help);
  }),
);

const textOf = (path: string): string | undefined => service.index.text(path);

connection.onDefinition((params) =>
  withDocument(params.textDocument.uri, [], (document, path) => service.definition(path, document.offsetAt(params.position)).map((l) => toLspLocation(l, textOf))),
);

connection.onReferences((params) =>
  withDocument(params.textDocument.uri, [], (document, path) =>
    service.references(path, document.offsetAt(params.position), params.context.includeDeclaration).map((l) => toLspLocation(l, textOf)),
  ),
);

connection.onPrepareRename((params) =>
  withDocument(params.textDocument.uri, null, (document, path) => {
    const target = service.prepareRename(path, document.offsetAt(params.position));
    if (target === null) throw new ResponseError(ErrorCodes.InvalidRequest, NOT_RENAMABLE_MESSAGE);
    return { range: toRange(document, target.start, target.end), placeholder: target.placeholder };
  }),
);

/** The script's `-meta.json` text, or null when there is none. A read error is logged and treated as no text. */
function metaTextOf(metaPath: string | null): string | null {
  if (metaPath === null || !existsSync(metaPath)) return null;
  try {
    return readFileSync(metaPath, "utf8");
  } catch (error) {
    connection.console.error(`Could not read ${metaPath}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function lspEdits(document: TextDocument, edits: readonly { start: number; end: number; newText: string }[]): { range: Range; newText: string }[] {
  return edits.map((e) => ({ range: toRange(document, e.start, e.end), newText: e.newText }));
}

connection.onRenameRequest((params) =>
  withDocument(params.textDocument.uri, null, (document, path) => {
    const metaPath = service.metaPathOf(path);
    const metaText = metaTextOf(metaPath);
    const result = service.rename(path, document.offsetAt(params.position), params.newName, metaText);
    if (typeof result === "string") throw new ResponseError(ErrorCodes.InvalidRequest, result);
    const changes: Record<string, { range: Range; newText: string }[]> = { [params.textDocument.uri]: lspEdits(document, result.edits) };
    if (metaPath !== null && result.metaEdits.length > 0) {
      const metaDocument = TextDocument.create(pathToUri(metaPath), "json", 0, metaText ?? "");
      changes[pathToUri(metaPath)] = lspEdits(metaDocument, result.metaEdits);
    }
    return { changes };
  }),
);

connection.onDocumentHighlight((params) =>
  withDocument(params.textDocument.uri, [], (document, path) =>
    service.highlights(path, document.offsetAt(params.position)).map((span) => ({ range: toRange(document, span.start, span.end) })),
  ),
);

connection.onDocumentFormatting((params) =>
  withDocument(params.textDocument.uri, [], (document, path) => {
    const formatted = service.format(path);
    return formatted === null ? [] : [{ range: toRange(document, 0, document.getText().length), newText: formatted }];
  }),
);

/**
 * The "Ignore this warning" actions for the diagnostics: each adds `//bml-ignore <code>` to its line. One action per
 * line and code, so two warnings of the same code on one line offer it once.
 */
function ignoreActionsFor(diagnostics: readonly LspDiagnostic[], document: TextDocument, path: string): CodeAction[] {
  const seen = new Set<string>();
  return diagnostics.flatMap((d): CodeAction[] => {
    const code = fromLspDiagnostic(d).code;
    const key = `${d.range.start.line}:${code}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const edit = service.ignoreEdit(path, d.range.start.line, code);
    if (edit === null) return [];
    return [
      {
        title: `Ignore this warning (${code}) on this line`,
        kind: CodeActionKind.QuickFix,
        diagnostics: [d],
        edit: { changes: { [document.uri]: [{ range: toRange(document, edit.start, edit.end), newText: edit.newText }] } },
      },
    ];
  });
}

/** An edit and not a command, so one undo brings the line back and the file is not saved. */
function duplicateDeclarationActionsFor(diagnostics: readonly LspDiagnostic[], document: TextDocument, path: string): CodeAction[] {
  return diagnostics.flatMap((d): CodeAction[] => {
    const found = fromLspDiagnostic(d);
    const edit = service.duplicateDeclarationEdit(path, found);
    if (edit === null) return [];
    return [
      {
        title: `Remove the first declaration of '${found.data?.name}' (line ${found.data?.line})`,
        kind: CodeActionKind.QuickFix,
        diagnostics: [d],
        edit: { changes: { [document.uri]: [{ range: toRange(document, edit.start, edit.end), newText: edit.newText }] } },
      },
    ];
  });
}

/** The user types the name, so this one is a command. The client changes the editor and saves nothing. */
function renameSecondActionsFor(diagnostics: readonly LspDiagnostic[], document: TextDocument): CodeAction[] {
  return diagnostics.flatMap((d): CodeAction[] => {
    const { code, data } = fromLspDiagnostic(d);
    if (code !== "duplicate-declaration" || data?.renameStart === undefined || !isJudgedText(document.getText(), data.judgedText)) return [];
    const title = `Give the second '${data.name}' its own name...`;
    const arg: RenameSecondArg = { uri: document.uri, name: data.name, start: Number(data.renameStart), judgedText: data.judgedText, suggestion: data.suggestion };
    return [{ title, kind: CodeActionKind.QuickFix, diagnostics: [d], command: { title, command: RENAME_SECOND_COMMAND, arguments: [arg] } }];
  });
}

connection.onRequest<ReturnType<typeof lspEdits> | string, void>(RENAME_SECOND_REQUEST, ({ uri, ...request }: RenameSecondParams) =>
  withDocument<ReturnType<typeof lspEdits> | string>(uri, "The script is not open any more.", (document, path) => {
    const edits = service.renameSecondDeclaration(path, request);
    return typeof edits === "string" ? edits : lspEdits(document, edits);
  }),
);

connection.onCodeAction((params) =>
  withDocument(params.textDocument.uri, [], (document, path) => [
    ...params.context.diagnostics.flatMap((d): CodeAction[] =>
      quickFixesFor(fromLspDiagnostic(d), path).map((fix) => ({
        title: fix.title,
        kind: CodeActionKind.QuickFix,
        diagnostics: [d],
        command: { title: fix.title, command: fix.command, arguments: fix.args },
      })),
    ),
    ...duplicateDeclarationActionsFor(params.context.diagnostics, document, path),
    ...renameSecondActionsFor(params.context.diagnostics, document),
    ...ignoreActionsFor(params.context.diagnostics, document, path),
  ]),
);

function toCallHierarchyItem(item: BmlCallHierarchyItem): CallHierarchyItem {
  const zeroRange = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  return {
    name: item.name,
    kind: SymbolKind.Function,
    detail: item.detail,
    uri: pathToFileURL(item.path).toString(),
    range: zeroRange,
    selectionRange: zeroRange,
    data: item,
  };
}

function spansToRanges(path: string, spans: readonly { start: number; end: number }[]) {
  const text = textOf(path);
  if (text === undefined) return [];
  const doc = TextDocument.create(pathToFileURL(path).toString(), "bml", 0, text);
  return spans.map((s) => toRange(doc, s.start, s.end));
}

/** The `.bml` file the user is editing, sent by the client; the workspace symbol search ranks its environment first. */
let activePath: string | undefined;

connection.onNotification(ACTIVE_EDITOR_NOTIFICATION, (params: { path: string | null }) => {
  activePath = params.path ?? undefined;
});

const SYMBOL_KIND: Record<WorkspaceSymbolKind, SymbolKind> = {
  library: SymbolKind.Function,
  attribute: SymbolKind.Variable,
  dataTable: SymbolKind.Struct,
};

function toSymbolInformation(item: WorkspaceSymbolItem): SymbolInformation {
  const position = { line: item.line, character: 0 };
  return {
    name: item.name,
    kind: SYMBOL_KIND[item.kind],
    containerName: item.container,
    location: { uri: pathToFileURL(item.path).toString(), range: { start: position, end: position } },
  };
}

connection.onRequest(LIBRARY_USE_REQUEST, async (params: LibraryUseParams) => {
  await settingsRead;
  return service.libraryUse(params);
});

connection.onRequest(SKIPPED_CHECKS_REQUEST, async ({ folder }: SkippedChecksParams) => {
  await settingsRead;
  return service.skippedChecks(folder);
});

connection.onWorkspaceSymbol((params) => workspaceSymbols(service.index, { query: params.query, activePath }).map(toSymbolInformation));

connection.onDocumentSymbol((params) =>
  withDocument(params.textDocument.uri, [], (document, path): DocumentSymbol[] =>
    service.documentSymbols(path).map((s) => {
      const range = toRange(document, s.start, s.end);
      return {
        name: s.name,
        detail: s.detail,
        kind: s.kind === "call" ? SymbolKind.Function : s.kind === "parameter" ? SymbolKind.TypeParameter : SymbolKind.Variable,
        range,
        selectionRange: range,
      };
    }),
  ),
);

connection.onDocumentLinks((params) =>
  withDocument(params.textDocument.uri, [], (document, path) =>
    service.documentLinks(path).map((l) => ({ range: toRange(document, l.start, l.end), target: l.target, tooltip: l.tooltip })),
  ),
);

connection.onFoldingRanges((params) =>
  withDocument(params.textDocument.uri, [], (_document, path) =>
    service.foldingRanges(path).map((r) => ({
      startLine: r.startLine,
      endLine: r.endLine,
      kind: r.kind === "comment" ? FoldingRangeKind.Comment : r.kind === "region" ? FoldingRangeKind.Region : undefined,
    })),
  ),
);

connection.languages.semanticTokens.on((params) =>
  withDocument(params.textDocument.uri, { data: [] }, (document, path) => {
    const data: number[] = [];
    let prevLine = 0;
    let prevChar = 0;
    for (const tok of service.semanticTokens(path)) {
      const pos = document.positionAt(tok.start);
      const deltaLine = pos.line - prevLine;
      const deltaChar = deltaLine === 0 ? pos.character - prevChar : pos.character;
      const { typeIndex, modifierMask } = semanticTokenEncoding(tok.tokenType);
      data.push(deltaLine, deltaChar, tok.length, typeIndex, modifierMask);
      prevLine = pos.line;
      prevChar = pos.character;
    }
    return { data };
  }),
);

connection.languages.callHierarchy.onPrepare((params) =>
  withDocument(params.textDocument.uri, null, (document, path) => {
    const item = service.prepareCallHierarchy(path, document.offsetAt(params.position));
    return item === null ? null : [toCallHierarchyItem(item)];
  }),
);

connection.languages.callHierarchy.onIncomingCalls((params) => {
  const item = params.item.data as BmlCallHierarchyItem | undefined;
  if (item === undefined) return [];
  return service.incomingCalls(item).map((c) => ({
    from: toCallHierarchyItem(c.from),
    fromRanges: spansToRanges(c.from.path, c.fromSpans),
  }));
});

connection.languages.callHierarchy.onOutgoingCalls((params) => {
  const item = params.item.data as BmlCallHierarchyItem | undefined;
  if (item === undefined) return [];
  return service.outgoingCalls(item).map((c) => ({
    to: toCallHierarchyItem(c.to),
    fromRanges: spansToRanges(item.path, c.fromSpans),
  }));
});

connection.onCodeLens((params) =>
  withDocument(params.textDocument.uri, [], (_document, path) => {
    const refs = service.referenceCount(path);
    if (refs === null) return [];
    const zeroRange = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    return [
      {
        range: zeroRange,
        command: {
          title: `${refs} reference${refs === 1 ? "" : "s"}`,
          command: "editor.action.showReferences",
          arguments: [params.textDocument.uri, { line: 0, character: 0 }, []],
        },
      },
      {
        range: zeroRange,
        command: {
          title: "Open Script Panel",
          command: "argano.bml.editMetadata",
        },
      },
    ];
  }),
);

documents.listen(connection);
connection.listen();
