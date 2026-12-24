// "BML: Pre-Publish Check" - audits modified (or active) BML files for publish readiness.

import { dirname } from "node:path";
import * as vscode from "vscode";
import { findLoopStringConcats } from "../../shared/code-transforms.ts";
import { calculateComplexity } from "../../shared/complexity.ts";
import type { Diagnostic } from "../../shared/diagnostics.ts";
import { parse } from "../../shared/parser.ts";
import { auditScriptForPublish } from "../../shared/pre-publish.ts";
import type { PrePublishIssue } from "../../shared/pre-publish.ts";
import { walk } from "../../shared/analysis.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, readTextFile } from "../files.ts";
import { loadRuleSettingsFor } from "../rule-settings.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";

function quickDiagnosticsForAudit(source: string): Diagnostic[] {
  const program = parse(source).program;
  const diags: Diagnostic[] = [];
  walk(program, (node) => {
    if (node.kind === "Print") {
      diags.push({ code: "print-statement", severity: "hint", message: "print", start: node.start, end: node.end });
    }
  });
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

export async function prePublishCheckCommand(service: EnvironmentService, output: vscode.OutputChannel, tracker: ValidationTracker): Promise<void> {
  const dirty = (await tracker.trackedDirtyFiles()).filter((d) => !service.isUnselected(d.bmlPath));
  const active = vscode.window.activeTextEditor?.document.uri.fsPath;
  const targets =
    dirty.length > 0
      ? dirty.map((d) => d.bmlPath)
      : active !== undefined && isBmlPath(active) && !service.isUnselected(active)
        ? [active]
        : [];

  if (targets.length === 0) {
    void vscode.window.showInformationMessage("No modified .bml files or active .bml editor to check.");
    return;
  }

  const allIssues: PrePublishIssue[] = [];
  for (const filePath of targets) {
    const source = await readLiveOrDisk(filePath);
    if (source === null) continue;
    const parsed = parse(source);
    const metrics = calculateComplexity(parsed.program, source);
    const validationStatus = await tracker.statusForPath(filePath);
    const diagnostics = quickDiagnosticsForAudit(source);
    const workspaceRoot = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath))?.uri.fsPath ?? dirname(filePath);
    const rules = loadRuleSettingsFor(filePath, workspaceRoot, (path, error) => log(output, `Ignoring invalid ${path}`, error));
    const suppress = { comments: parsed.comments, rules };
    allIssues.push(...auditScriptForPublish({ filePath, source, validationStatus, diagnostics, metrics, suppress }));
  }

  const errors = allIssues.filter((i) => i.severity === "error");
  const warnings = allIssues.filter((i) => i.severity === "warning");

  const lines = [
    `Pre-Publish Check (${targets.length} file(s)): ${errors.length} error(s), ${warnings.length} warning(s)`,
    ...allIssues.map((i) => `  [${i.severity.toUpperCase()}] ${i.filePath} (${i.rule}): ${i.message}`),
  ];
  log(output, lines.join("\n"));
  output.show(true);

  if (errors.length === 0 && warnings.length === 0) {
    void vscode.window.showInformationMessage(`Pre-Publish Check passed for ${targets.length} file(s). Ready to publish.`);
  } else {
    void vscode.window.showWarningMessage(
      `Pre-Publish Check found ${errors.length} error(s) and ${warnings.length} warning(s) across ${targets.length} file(s). See Argano BML output.`,
    );
  }
}
