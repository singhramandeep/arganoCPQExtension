// The "Guides" button in the bottom bar, beside the customer and environment. It is always there.

import * as vscode from "vscode";

export function registerGuidesButton(context: vscode.ExtensionContext): void {
  // Between the environment (100) and Validate (99).
  const item = vscode.window.createStatusBarItem("argano.bml.guides", vscode.StatusBarAlignment.Left, 99.5);
  item.name = "CPQ Workbench guides";
  item.text = "$(book) Guides";
  item.tooltip = "Open the guides of the Oracle CPQ BML Workbench";
  item.command = "argano.bml.openUserGuide";
  item.show();
  context.subscriptions.push(item);
}
