// Right-click actions of the Argano CPQ Explorer that copy a name or show a Script in the computer's file manager.

import * as vscode from "vscode";
import type { BmlTreeNode } from "../bml-tree-view.ts";

/** The rows with a name that code or a query needs. It is the label, except of a script, whose label is the CPQ name. */
const NAMED: ReadonlySet<string> = new Set<BmlTreeNode["kind"]>(["script", "attribute", "dataTable", "dataTableIndex"]);

export async function copyRowName(node?: Pick<BmlTreeNode, "kind" | "label" | "variableName">): Promise<void> {
  if (node === undefined || !NAMED.has(node.kind)) return;
  const name = node.variableName ?? node.label;
  await vscode.env.clipboard.writeText(name);
  vscode.window.setStatusBarMessage(`Copied ${name}`, 3000);
}

export async function revealScript(node?: { path?: string }): Promise<void> {
  if (node?.path !== undefined) await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(node.path));
}
