// Selects the row of a CPQ user or a user group in the CPQ Explorer after a click on its link in the Users and Groups page.

import type * as vscode from "vscode";
import type { BmlTreeDataProvider } from "./bml-tree-view.ts";
import type { OpenedByLink } from "./commands/users-and-groups.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { selectRow } from "./select-row.ts";
import type { RowView } from "./select-row.ts";

/** A row beyond the first ones is added to its list for it. Of two quick clicks only the last one counts. */
export function personSelector(view: RowView, tree: Pick<BmlTreeDataProvider, "addPerson" | "rowOfPerson">, service: Pick<EnvironmentService, "labelOf">, output: vscode.OutputChannel, pauseMs?: number): (opened: OpenedByLink) => Promise<void> {
  let newest: OpenedByLink | undefined;
  return async (opened) => {
    newest = opened;
    tree.addPerson(opened);
    const isSelected = await selectRow(view, () => (newest === opened ? tree.rowOfPerson(opened) : null), pauseMs);
    // The details are open already, so this is no reason for an error message. The log must not say who it was.
    if (!isSelected && newest === opened) log(output, `The Explorer has no row to select for a ${opened.kind} of ${service.labelOf(opened.customer, opened.environment)}`);
  };
}
