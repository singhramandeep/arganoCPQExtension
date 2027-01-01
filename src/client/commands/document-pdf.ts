// "BML: Save Developer Document as PDF": makes a PDF of the document of a script, without an AI model. Started from the script or from the document.
// It holds customer code, so it goes only where the user chooses, and nothing of it is logged.

import { homedir } from "node:os";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { placeLabel } from "../../shared/environment-tags.ts";
import { safeFileName } from "../../shared/cpq-tasks.ts";
import { isDocumentPath } from "../../shared/developer-document.ts";
import { markdownPdf } from "../../shared/markdown-pdf.ts";
import { unprintableIn, unprintableText } from "../../shared/pdf-text.ts";
import { showErrorMessage, showSaveDialog, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { sayWhereSaved } from "./change-request.ts";
import { documentPathOf } from "./developer-document.ts";
import { readLiveOrDiskText, resolveTargetUri } from "./validate.ts";

export async function saveDocumentAsPdfCommand({ service, output }: { service: EnvironmentService; output: vscode.OutputChannel }, source?: vscode.Uri | { path?: string }): Promise<void> {
  const given = source === undefined ? undefined : "fsPath" in source ? source : source.path === undefined ? undefined : vscode.Uri.file(source.path);
  const isDocument = given !== undefined && isDocumentPath(given.fsPath);
  const uri = isDocument ? given : resolveTargetUri(given);
  if (uri === null) return void showWarningMessage("Open a .bml file to save its developer document as a PDF.");
  try {
    const path = isDocument ? uri.fsPath : documentPathOf(uri.fsPath);
    const markdown = path === null ? null : await readLiveOrDiskText(vscode.Uri.file(path));
    if (path === null || markdown === null) {
      const answer = await vscode.window.showInformationMessage(`${basename(uri.fsPath)} has no saved developer document yet.`, "Create Developer Document");
      if (answer !== undefined) await vscode.commands.executeCommand("argano.bml.createDeveloperDocument", uri);
      return;
    }
    const missing = unprintableIn(markdown);
    if (missing.length > 0) {
      const answer = await showWarningMessage("A PDF cannot show some characters of this document.", { modal: true, detail: unprintableText(missing) }, "Save Anyway");
      if (answer !== "Save Anyway") return;
    }
    const name = basename(path).replace(/\.md$/i, "");
    const target = await showSaveDialog({
      title: "Save the Developer Document (it holds customer code)",
      defaultUri: vscode.Uri.file(join(homedir(), "Downloads", safeFileName(`${name}.pdf`))),
      filters: { PDF: ["pdf"] },
    });
    if (target === undefined) return;
    const place = service.placeOf(uri.fsPath);
    await vscode.workspace.fs.writeFile(target, markdownPdf(markdown, { fallbackTitle: name, place: place === null ? "" : placeLabel(place) }));
    await sayWhereSaved([target]);
  } catch (error) {
    log(output, "The developer document could not be saved as a PDF", error);
    void showErrorMessage(`The PDF could not be saved: ${error instanceof Error ? error.message : String(error)}`);
  }
}
