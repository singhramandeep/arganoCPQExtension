// The rows of Saved Searches in the CPQ Explorer: rename, duplicate, export, import and delete. Nothing here runs a search.

import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { cleanName, exportText, freeName, MAX_NAME, readExport } from "../../shared/saved-searches.ts";
import type { SavedSearch } from "../../shared/saved-searches.ts";
import { safeFileName } from "../../shared/cpq-tasks.ts";
import { showErrorMessage, showInputBox, showOpenDialog, showSaveDialog, showWarningMessage } from "../dialogs.ts";
import type { SavedSearches } from "../saved-searches-store.ts";

const MAX_FILE = 5 * 1024 * 1024;

/** A name that no other saved search of the customer has, or undefined when the user cancels. */
export async function askSearchName(store: SavedSearches, customer: string, title: string, value: string, id?: string): Promise<string | undefined> {
  const name = await showInputBox({
    title,
    prompt: "Name of the saved search",
    value,
    validateInput: (text) => {
      const clean = cleanName(text);
      if (clean === "") return "Enter a name.";
      if (text.trim().length > MAX_NAME) return `Use at most ${MAX_NAME} characters.`;
      const other = store.named(customer, clean);
      return other === undefined || other.id === id ? undefined : "Another saved search has this name.";
    },
  });
  return name === undefined ? undefined : cleanName(name);
}

export async function renameSavedSearch(store: SavedSearches, customer: string, search: SavedSearch): Promise<void> {
  const name = await askSearchName(store, customer, "Rename Saved Search", search.name, search.id);
  if (name !== undefined) await store.save(customer, { ...search, name }, search.id);
}

export async function duplicateSavedSearch(store: SavedSearches, customer: string, search: SavedSearch): Promise<void> {
  await store.save(customer, { ...search, name: freeName(search.name, store.of(customer).map(({ name }) => name)) });
}

export async function deleteSavedSearch(store: SavedSearches, customer: string, search: SavedSearch): Promise<void> {
  const answer = await showWarningMessage(`Delete the saved search "${search.name}"?`, { modal: true, detail: "This cannot be undone. Documents that you made with it stay." }, "Delete");
  if (answer === "Delete") await store.delete(customer, search.id);
}

export async function exportSavedSearch(search: SavedSearch): Promise<void> {
  let withSelection = false;
  if (search.selection !== null) {
    const answer = await showWarningMessage(
      "Also export which results are selected?",
      { modal: true, detail: "The file then has the names and paths of the customer's scripts. Without it, every result is selected after an import." },
      "Without Selection",
      "With Selection",
    );
    if (answer === undefined) return;
    withSelection = answer === "With Selection";
  }
  const target = await showSaveDialog({ title: "Export Saved Search", defaultUri: vscode.Uri.file(join(homedir(), "Downloads", safeFileName(`${search.name}.json`))), filters: { JSON: ["json"] } });
  if (target === undefined) return;
  await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(exportText(search, withSelection)));
  void vscode.window.showInformationMessage(`Exported to ${target.fsPath}. Your own texts and filters can hold names of the customer, so read them before you share the file.`);
}

/** Null when nothing was imported. */
export async function importSavedSearch(store: SavedSearches, customer: string): Promise<SavedSearch | null> {
  const [file] = (await showOpenDialog({ title: `Import a Saved Search for ${customer}`, canSelectMany: false, filters: { JSON: ["json"] } })) ?? [];
  if (file === undefined) return null;
  const { size } = await vscode.workspace.fs.stat(file);
  const read = size > MAX_FILE ? { problem: "The file is too large." } : readExport(new TextDecoder().decode(await vscode.workspace.fs.readFile(file)));
  if ("problem" in read) {
    void showErrorMessage(`Nothing was imported. ${read.problem}`);
    return null;
  }
  const { search } = read;
  const other = store.named(customer, search.name);
  if (other === undefined) return store.save(customer, search);
  const answer = await showWarningMessage(`${customer} already has a saved search "${other.name}".`, { modal: true }, { title: "Replace" }, { title: "Keep Both" }, { title: "Skip", isCloseAffordance: true });
  if (answer?.title === "Replace") return store.save(customer, search, other.id);
  if (answer?.title === "Keep Both") return store.save(customer, { ...search, name: freeName(search.name, store.of(customer).map(({ name }) => name)) });
  return null;
}
