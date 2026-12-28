// "Create Document" on the BML Search page: asks for the kind of file and the place, and writes the Change request there.
// The file holds customer code, so nothing is written without that choice, and nothing of it is logged.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { changeRequestMarkdown, changeRequestPdf, unprintable } from "../../shared/change-request.ts";
import type { ChangeRequest } from "../../shared/change-request.ts";
import { safeFileName } from "../../shared/cpq-tasks.ts";

type Kind = "md" | "pdf";

const KINDS: readonly (vscode.QuickPickItem & { kinds: Kind[] })[] = [
  { label: "Markdown", description: ".md, with check boxes to track the work", kinds: ["md"] },
  { label: "PDF", description: ".pdf, to read or print", kinds: ["pdf"] },
  { label: "Markdown and PDF", description: "Two files with the same name", kinds: ["md", "pdf"] },
];

async function kindsFor(request: ChangeRequest): Promise<Kind[] | null> {
  const picked = await vscode.window.showQuickPick(KINDS, { title: "Create Document", placeHolder: "Which file do you want?" });
  if (picked === undefined) return null;
  const missing = picked.kinds.includes("pdf") ? unprintable(request) : [];
  if (missing.length === 0) return picked.kinds;
  const answer = await vscode.window.showWarningMessage(
    "A PDF cannot show some characters of this document.",
    { modal: true, detail: `They would be "?" in the PDF: ${missing.slice(0, 20).join(" ")}${missing.length > 20 ? " ..." : ""}\n\nMarkdown shows them all.` },
    "Create Markdown",
    "Create Anyway",
  );
  return answer === undefined ? null : answer === "Create Markdown" ? ["md"] : picked.kinds;
}

/** The files that were written, or null when the user stopped. */
export async function saveChangeRequest(request: ChangeRequest): Promise<vscode.Uri[] | null> {
  const kinds = await kindsFor(request);
  if (kinds === null) return null;
  const [first] = kinds;
  const target = await vscode.window.showSaveDialog({
    title: "Save the Document (it holds customer code)",
    defaultUri: vscode.Uri.file(join(homedir(), "Downloads", safeFileName(`${request.title}.${first}`))),
    filters: first === "md" ? { Markdown: ["md"] } : { PDF: ["pdf"] },
  });
  if (target === undefined) return null;
  const base = target.fsPath.replace(/\.(md|pdf)$/i, "");
  const files = kinds.map((kind, at) => ({ kind, uri: at === 0 ? target : vscode.Uri.file(`${base}.${kind}`) }));
  // The dialog asked only about the first file.
  const taken = files.slice(1).find(({ uri }) => existsSync(uri.fsPath));
  if (taken !== undefined && (await vscode.window.showWarningMessage(`${taken.uri.fsPath} exists already. Replace it?`, { modal: true }, "Replace")) !== "Replace") return null;
  for (const { kind, uri } of files) await vscode.workspace.fs.writeFile(uri, kind === "md" ? new TextEncoder().encode(changeRequestMarkdown(request)) : changeRequestPdf(request));
  return files.map(({ uri }) => uri);
}

export async function sayWhereSaved(files: readonly vscode.Uri[]): Promise<void> {
  const buttons = files.map((file) => (file.fsPath.toLowerCase().endsWith(".pdf") ? "Open PDF" : "Open Markdown"));
  const answer = await vscode.window.showInformationMessage(`Saved ${files.map((file) => file.fsPath).join(" and ")}. It holds customer code, so be careful where you share it.`, ...buttons);
  const file = files[buttons.findIndex((button) => button === answer)];
  if (file === undefined) return;
  if (answer === "Open PDF") await vscode.env.openExternal(file);
  else await vscode.commands.executeCommand("markdown.showPreview", file);
}
