// Asks which commerce process a moved Commerce library belongs to, and lists them for the New Library page.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { commerceProcessesOf, DEFAULT_COMMERCE_PROCESS, defaultCommerceProcess } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import { showQuickPick } from "../dialogs.ts";

/** The process folders of an environment's downloaded code. */
export function processFolders(root: string): string[] {
  const dir = join(root, "commerceAndDocuments", "processDefinition");
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
}

export interface ProcessOption {
  name: string;
  label: string;
  isDefault: boolean;
}

/** The CPQ name and the variable name of a process, for the user. */
export type ProcessTitle = (processVarName: string) => string;

/** Only the selected processes, the default one first. Until a selection is saved, also the ones on disk. Never empty. */
export function processOptions(root: string, env?: Environment, title: ProcessTitle = (name) => name): ProcessOption[] {
  const configured = env === undefined ? [] : commerceProcessesOf(env);
  const defaultProcess = env === undefined ? undefined : defaultCommerceProcess(env).processVarName;
  const options = configured.map((p) => ({ name: p.processVarName, label: title(p.processVarName), isDefault: p.processVarName === defaultProcess }));
  if (selectedProcessesOf(env) === null) {
    for (const name of processFolders(root)) if (!options.some((o) => o.name === name)) options.push({ name, label: title(name), isDefault: false });
  }
  if (options.length === 0) options.push({ name: DEFAULT_COMMERCE_PROCESS.processVarName, label: title(DEFAULT_COMMERCE_PROCESS.processVarName), isDefault: true });
  return options.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.label.localeCompare(b.label));
}

/** Does not ask when there is only one. */
export async function pickProcess(root: string, env?: Environment, title?: ProcessTitle): Promise<string | undefined> {
  const items = processOptions(root, env, title).map((o) => ({ label: o.label, description: o.isDefault ? "Default" : "", process: o.name }));
  if (items.length === 1) return items[0].process;
  return (await showQuickPick(items, { title: "Commerce process (transaction level)" }))?.process;
}
