// Right-click actions of the Argano CPQ Explorer that copy a name or show a Script in the computer's file manager.

import * as vscode from "vscode";
import type { BmlTreeNode } from "../bml-tree-view.ts";

/** The rows whose label is the name as code or a query needs it: attributes are listed under their BML name (attribute-lists.ts). */
const NAMED: ReadonlySet<string> = new Set<BmlTreeNode["kind"]>(["script", "attribute", "dataTable", "dataTableIndex"]);

export async function copyRowName(node?: Pick<BmlTreeNode, "kind" | "label">): Promise<void> {
  if (node === undefined || !NAMED.has(node.kind)) return;
  await vscode.env.clipboard.writeText(node.label);
  vscode.window.setStatusBarMessage(`Copied ${node.label}`, 3000);
}

export async function revealScript(node?: { path?: string }): Promise<void> {
  if (node?.path !== undefined) await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(node.path));
}
