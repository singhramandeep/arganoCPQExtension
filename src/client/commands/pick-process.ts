// Asks which commerce process a new or moved Commerce library belongs to.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { commerceProcessesOf, DEFAULT_COMMERCE_PROCESS, defaultCommerceProcess } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";

/** The process folders of an environment's downloaded code. */
export function processFolders(root: string): string[] {
  const dir = join(root, "commerceAndDocuments", "processDefinition");
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
}

/** Offers only the selected processes. Until a selection is saved, also the ones on disk. Does not ask when there is only one. */
export async function pickProcess(root: string, env?: Environment): Promise<string | undefined> {
  const configured = env === undefined ? [] : commerceProcessesOf(env);
  const defaultProc = env === undefined ? undefined : defaultCommerceProcess(env).processVarName;
  const items = configured.map((p) => ({
    label: p.label ? `${p.label} (${p.processVarName})` : p.processVarName,
    description: p.processVarName === defaultProc ? "Default" : "",
    proc: p.processVarName,
  }));
  if (selectedProcessesOf(env) === null) {
    for (const name of processFolders(root)) if (!items.some((i) => i.proc === name)) items.push({ label: name, description: "", proc: name });
  }
  items.sort((a, b) => (a.proc === defaultProc ? -1 : b.proc === defaultProc ? 1 : a.label.localeCompare(b.label)));
  if (items.length === 1) return items[0].proc;
  if (items.length > 1) return (await vscode.window.showQuickPick(items, { title: "Commerce process (transaction level)" }))?.proc;
  return vscode.window.showInputBox({
    title: "Commerce process folder name",
    value: DEFAULT_COMMERCE_PROCESS.processVarName,
    validateInput: (v) => (v.trim() === "" ? "Required." : null),
  });
}
