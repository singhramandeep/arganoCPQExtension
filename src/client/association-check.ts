// Warns when a `files.associations` setting makes `.bml` files open as another language, and offers to remove it.

import * as vscode from "vscode";
import { bmlAssociationConflicts } from "../shared/file-associations.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import { log } from "./files.ts";

type AssociationScope = { target: vscode.ConfigurationTarget; value: unknown };

function associationScopes(): AssociationScope[] {
  const inspected = vscode.workspace.getConfiguration("files").inspect<Record<string, string>>("associations");
  return [
    { target: vscode.ConfigurationTarget.Global, value: inspected?.globalValue },
    { target: vscode.ConfigurationTarget.Workspace, value: inspected?.workspaceValue },
  ];
}

async function removeConflicts(scopes: AssociationScope[], output: vscode.OutputChannel): Promise<void> {
  const files = vscode.workspace.getConfiguration("files");
  for (const { target, value } of scopes) {
    const conflicts = bmlAssociationConflicts(value);
    if (conflicts.length === 0) continue;
    const kept = Object.fromEntries(Object.entries(value as Record<string, string>).filter(([pattern]) => !conflicts.includes(pattern)));
    await files.update("associations", kept, target);
    log(output, `Removed files.associations entries ${conflicts.join(", ")}`);
  }
}

export async function checkBmlAssociations(output: vscode.OutputChannel): Promise<void> {
  const scopes = associationScopes();
  const conflicts = scopes.flatMap((s) => bmlAssociationConflicts(s.value));
  if (conflicts.length === 0) return;
  const choice = await showWarningMessage(
    `Your files.associations setting (${conflicts.join(", ")}) opens .bml files as another language, so BML features are off for them. Remove it?`,
    "Remove it",
  );
  if (choice !== "Remove it") return;
  try {
    await removeConflicts(scopes, output);
    void vscode.window.showInformationMessage("Removed. Reopen your .bml files to get BML features.");
  } catch (error) {
    log(output, "Could not update files.associations", error);
    void showErrorMessage(`Could not update files.associations: ${error instanceof Error ? error.message : String(error)}`);
  }
}
