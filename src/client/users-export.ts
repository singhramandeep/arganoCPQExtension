// "Export..." on the Users and Groups page: what the page shows now, as Excel or CSV, only where the user chooses. The file
// holds personal data, so no message or log line has a name, a cell or the path of the file.

import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { counted } from "../shared/counted.ts";
import { changesTable, exportBytes, exportFileName, groupsTable, usersTable } from "../shared/user-export.ts";
import type { ExportFormat, ExportTable } from "../shared/user-export.ts";
import { visibleGroups, visibleUsers } from "../shared/user-search.ts";
import { showErrorMessage, showQuickPick, showSaveDialog } from "./dialogs.ts";
import { log } from "./files.ts";
import { chosenChanges, contextOf, foundIn } from "./webviews/users-pieces-html.ts";
import type { FetchedState, UsersTab } from "./webviews/users-pieces-html.ts";

interface Export {
  table: ExportTable;
  /** Of the data, in ISO time. */
  date: string;
  /** `42 users`, for the message. */
  what: string;
}

const FORMATS: readonly (vscode.QuickPickItem & { format: ExportFormat })[] = [
  { label: "Excel", description: ".xlsx", format: "xlsx" },
  { label: "CSV", description: ".csv", format: "csv" },
];

/** Every row that the filters leave, also those beyond the limit of the page. */
const EXPORTS: Readonly<Record<UsersTab, (state: FetchedState) => Export | null>> = {
  users: (state) => {
    const rows = visibleUsers(state.directory, state.users, contextOf(state));
    return { table: usersTable(state.directory, rows), date: state.directory.data.fetchedAt, what: counted(rows.length, "user") };
  },
  groups: (state) => {
    const rows = visibleGroups(state.directory, state.groups, contextOf(state));
    return { table: groupsTable(state.directory, rows, foundIn(state)), date: state.directory.data.fetchedAt, what: counted(rows.length, "group") };
  },
  changes: (state) => {
    const chosen = chosenChanges(state);
    return chosen === undefined ? null : { table: changesTable(state.directory, chosen.summary), date: chosen.date, what: counted(chosen.summary.changes.length, "change") };
  },
};

/** The message stays until the user closes it, so nothing waits for it. */
function sayWhatWasSaved(what: string, place: string, target: vscode.Uri): void {
  const button = "Show in Folder";
  void vscode.window.showInformationMessage(`Saved ${what} of ${place}. The file holds personal data, so be careful where you keep it and who gets it.`, button).then((answer) => {
    if (answer === button) void vscode.commands.executeCommand("revealFileInOS", target);
  });
}

/** `place`: the environment as the user knows it. */
export async function exportFromPage(state: FetchedState, list: UsersTab, { place, output }: { place: string; output: vscode.OutputChannel }): Promise<void> {
  const made = EXPORTS[list](state);
  if (made === null || made.table.length === 0) return void vscode.window.showInformationMessage("There is nothing to export.");
  const picked = await showQuickPick(FORMATS, { title: `Export ${made.what}`, placeHolder: "Which file do you want?" });
  if (picked === undefined) return;
  const { format, label } = picked;
  const target = await showSaveDialog({
    title: "Save the Export (it holds personal data)",
    defaultUri: vscode.Uri.file(join(homedir(), "Downloads", exportFileName(place, list, made.date, format))),
    filters: { [label]: [format] },
  });
  if (target === undefined) return;
  try {
    await vscode.workspace.fs.writeFile(target, exportBytes(made.table, format, list));
  } catch (error) {
    // The text of the error has the path of the file, and a path can have a name in it.
    const code = (error as { code?: unknown } | null)?.code;
    log(output, `The export of ${list} of ${place} could not be saved${typeof code === "string" ? ` (${code})` : ""}`);
    void showErrorMessage("The file could not be saved. It can be open in another program: close it there, or choose another name or folder.");
    return;
  }
  sayWhatWasSaved(made.what, place, target);
}
