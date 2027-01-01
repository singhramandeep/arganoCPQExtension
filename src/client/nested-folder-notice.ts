// Says once that an environment has a second folder inside its own one. Versions before 0.1.126 saved files there
// when only the environment's own folder was open. The folder can hold changes of the user, so it is never touched.

import { environmentLabel } from "../shared/environment-tags.ts";
import * as vscode from "vscode";
import { showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import type { State } from "./steady-state.ts";

const TOLD_KEY = "argano.bml.nestedFoldersTold";
const SHOW = "Show Folder";

export async function tellAboutNestedFolders(service: Pick<EnvironmentService, "existingFolders" | "nestedFolder">, state: State): Promise<void> {
  for (const { customer, environment, path } of service.existingFolders()) {
    const nested = service.nestedFolder(customer, environment.name);
    const told = state.get<string[]>(TOLD_KEY) ?? [];
    if (nested === null || told.includes(nested)) continue;
    await state.update(TOLD_KEY, [...told, nested]);
    const text = `${environmentLabel(customer, environment)} has a second folder inside its own one: ${nested}. An older version saved files there. Only ${path} is used now. Copy what you still need, then delete the second folder yourself.`;
    void showWarningMessage(text, SHOW).then((choice) => {
      if (choice === SHOW) void vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(nested));
    });
  }
}
