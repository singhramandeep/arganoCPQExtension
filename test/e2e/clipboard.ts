// Tells whether this computer has a clipboard now. A locked computer or a remote session has none.
import * as vscode from "vscode";

/** Leaves "probe" on the clipboard. Prints what is skipped, so that a run never hides it. */
export async function hasClipboard(notChecked: string): Promise<boolean> {
  await vscode.env.clipboard.writeText("probe");
  if ((await vscode.env.clipboard.readText()) === "probe") return true;
  console.log(`  SKIPPED - this computer has no clipboard now, so ${notChecked} was not checked`);
  return false;
}
