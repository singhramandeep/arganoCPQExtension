// "BML: Pre-Publish Check" - audits modified (or active) BML files for publish readiness.

import * as vscode from "vscode";
import { findLoopStringConcats } from "../../shared/code-transforms.ts";
import { calculateComplexity } from "../../shared/complexity.ts";
import type { Diagnostic } from "../../shared/diagnostics.ts";
import { parse } from "../../shared/parser.ts";
import { auditScriptForPublish, prePublishSummary } from "../../shared/pre-publish.ts";
import type { PrePublishIssue } from "../../shared/pre-publish.ts";
import { activePrints } from "../../shared/debug-prints.ts";
import { showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, readTextFile } from "../files.ts";
import { scriptResults } from "../script-results.ts";
import { scriptRules } from "../script-rules.ts";
import { normalizePath } from "../../shared/pathing.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";

function quickDiagnosticsForAudit(source: string): Diagnostic[] {
  const program = parse(source).program;
  const diags: Diagnostic[] = activePrints(program).map(({ start, end }) => ({ code: "print-statement", severity: "hint", message: "print", start, end }));
  for (const concat of findLoopStringConcats(program)) {
    diags.push({ code: "string-concat-in-loop", severity: "warning", message: "concat", start: concat.start, end: concat.end });
  }
  return diags;
}

async function readLiveOrDisk(filePath: string): Promise<string | null> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath === filePath);
  if (open !== undefined) return open.getText();
  return readTextFile(filePath);
}

export async function prePublishCheckCommand(service: EnvironmentService, output: vscode.OutputChannel, tracker: ValidationTracker, clicked?: vscode.Uri): Promise<void> {
  const dirty = (await tracker.trackedDirtyFiles()).filter((d) => !service.isUnselected(d.bmlPath));
  const active = vscode.window.activeTextEditor?.document.uri.fsPath;
  // The script that the user chose is always checked, also when only others are changed.
  const chosen = clicked !== undefined && isBmlPath(clicked.fsPath) && !service.isUnselected(clicked.fsPath) ? [clicked.fsPath] : [];
  const targets =
    dirty.length + chosen.length > 0
      ? [...chosen, ...dirty.map((d) => d.bmlPath).filter((path) => !chosen.some((c) => normalizePath(c) === normalizePath(path)))]
      : active !== undefined && isBmlPath(active) && !service.isUnselected(active)
        ? [active]
        : [];

  if (targets.length === 0) {
    void vscode.window.showInformationMessage("No modified .bml files or active .bml editor to check.");
    return;
  }

  const allIssues: PrePublishIssue[] = [];
  let leftOutCount = 0;
  for (const filePath of targets) {
    const { rules, isLeftOut } = scriptRules(filePath, output);
    if (isLeftOut) {
      leftOutCount++;
      continue;
    }
    const source = await readLiveOrDisk(filePath);
    if (source === null) continue;
    const parsed = parse(source);
    const metrics = calculateComplexity(parsed.program, source);
    const validationStatus = await tracker.statusForPath(filePath);
    const diagnostics = quickDiagnosticsForAudit(source);
    const suppress = { comments: parsed.comments, rules };
    const issues = auditScriptForPublish({ filePath, source, validationStatus, diagnostics, metrics, suppress });
    allIssues.push(...issues);
    scriptResults.set(filePath, "prePublish", { title: "Pre-Publish Check", place: "", passed: !issues.some((i) => i.severity === "error"), issues: issues.map(({ line = null, message, severity }) => ({ line, message, severity })), code: source });
  }

  const { passed, message } = prePublishSummary(targets.length - leftOutCount, leftOutCount, allIssues);
  log(output, [message, ...allIssues.map((i) => `  [${i.severity.toUpperCase()}] ${i.filePath} (${i.rule}): ${i.message}`)].join("\n"));
  output.show(true);

  const pointer = allIssues.length > 0 ? " See Oracle CPQ BML Workbench output." : "";
  if (passed) void vscode.window.showInformationMessage(message);
  else void showWarningMessage(`${message}${pointer}`);
}
