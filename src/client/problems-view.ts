// The "Problems in Current File" view: the problems of the active .bml file only.
// The built-in Problems panel lists every file, and VS Code offers no API to set its filter.

import * as vscode from "vscode";
import { problemsDescription, sortProblems } from "../shared/problems-view.ts";
import type { ProblemItem, ProblemSeverity } from "../shared/problems-view.ts";

const VIEW_ID = "argano.bml.currentFileProblems";
const NO_BML_MESSAGE = "Open a .bml file to see its problems.";

const ICONS: Record<ProblemSeverity, string> = { error: "error", warning: "warning", info: "info", hint: "lightbulb" };

function severityOf(severity: vscode.DiagnosticSeverity): ProblemSeverity {
  if (severity === vscode.DiagnosticSeverity.Error) return "error";
  if (severity === vscode.DiagnosticSeverity.Warning) return "warning";
  if (severity === vscode.DiagnosticSeverity.Information) return "info";
  return "hint";
}

function problemOf(diagnostic: vscode.Diagnostic): ProblemItem {
  const { start, end } = diagnostic.range;
  return { line: start.line, character: start.character, endLine: end.line, endCharacter: end.character, severity: severityOf(diagnostic.severity), message: diagnostic.message };
}

function activeBmlEditor(): vscode.TextEditor | undefined {
  const editor = vscode.window.activeTextEditor;
  return editor?.document.languageId === "bml" ? editor : undefined;
}

/** The problems of the active .bml file in document order, or undefined when no .bml editor is active. */
function activeFileProblems(): { uri: vscode.Uri; problems: ProblemItem[] } | undefined {
  const editor = activeBmlEditor();
  if (editor === undefined) return undefined;
  const problems = vscode.languages.getDiagnostics(editor.document.uri).map(problemOf);
  return { uri: editor.document.uri, problems: sortProblems(problems) };
}

function treeItemOf(uri: vscode.Uri, problem: ProblemItem): vscode.TreeItem {
  const item = new vscode.TreeItem(problem.message);
  item.description = `line ${problem.line + 1}`;
  item.iconPath = new vscode.ThemeIcon(ICONS[problem.severity]);
  const selection = new vscode.Range(problem.line, problem.character, problem.endLine, problem.endCharacter);
  item.command = { title: "Go to Problem", command: "vscode.open", arguments: [uri, { selection }] };
  return item;
}

class CurrentFileProblemsProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private items: vscode.TreeItem[] = [];

  /** Recomputes the list from the active file and shows the count on the view. */
  refresh(view: vscode.TreeView<vscode.TreeItem>): void {
    const current = activeFileProblems();
    this.items = current === undefined ? [] : current.problems.map((problem) => treeItemOf(current.uri, problem));
    view.description = current === undefined ? undefined : problemsDescription(current.problems);
    view.message = current === undefined ? NO_BML_MESSAGE : undefined;
    this.changed.fire();
  }

  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }

  getChildren(): vscode.TreeItem[] {
    return this.items;
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export function registerCurrentFileProblems(context: vscode.ExtensionContext): void {
  const provider = new CurrentFileProblemsProvider();
  const view = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: provider, showCollapseAll: false });
  const refresh = (): void => provider.refresh(view);
  context.subscriptions.push(
    view,
    provider,
    vscode.languages.onDidChangeDiagnostics(refresh),
    vscode.window.onDidChangeActiveTextEditor(refresh),
  );
  refresh();
}
