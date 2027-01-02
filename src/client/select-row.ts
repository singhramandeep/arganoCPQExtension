// Selects a row in the Explorer: that of a script, or of a CPQ user or user group.

import type * as vscode from "vscode";
import type { BmlTreeNode } from "./bml-tree-view.ts";

export type RowView = Pick<vscode.TreeView<BmlTreeNode>, "reveal" | "selection">;

const TRIES = 5;
const PAUSE_MS = 250;

/** The rows are made again with every refresh, so a row is known by its path, or by its ID when it has none. */
const isSameRow = (a: BmlTreeNode, b: BmlTreeNode): boolean => (a.path ?? a.rowId) !== undefined && a.path === b.path && a.rowId === b.rowId;

/**
 * Opening a script paints the Explorer again, and VS Code then drops a selection that is not finished. So the row is looked
 * up and selected again until it is selected. False when the Explorer does not show the row, or when it did not work.
 */
export async function selectRow(view: RowView, find: () => BmlTreeNode | null, pauseMs = PAUSE_MS): Promise<boolean> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const row = find();
    if (row === null) return false;
    try {
      await view.reveal(row, { select: true, focus: false });
    } catch {
      // The rows changed while VS Code looked for this one.
    }
    await new Promise((resume) => setTimeout(resume, pauseMs));
    if (view.selection.some((selected) => isSameRow(selected, row))) return true;
  }
  return false;
}
