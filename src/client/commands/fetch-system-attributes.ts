// "BML: Fetch System Attributes" - saves the environment's system attributes as metadata/system-attributes.json and .md.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import { analyzeSystemAttributes, renderSystemAttributesMarkdown } from "../../shared/analyze-code.ts";
import type { ScriptInput } from "../../shared/analyze-code.ts";
import { parseProcessAttributesJson } from "../../shared/attributes.ts";
import type { ProcessAttributesFile } from "../../shared/attributes.ts";
import { environmentFolderName } from "../../shared/environments.ts";
import { parseSystemAttributes, parseSystemAttributesJson, serializeSystemAttributes, SYSTEM_ATTRIBUTES_JSON, SYSTEM_ATTRIBUTES_MD } from "../../shared/system-attributes.ts";
import { isProcessSelected, selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import type { SystemAttribute } from "../../shared/system-attributes.ts";
import { fetchSystemAttributes } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, readTextFile, writeTextFile } from "../files.ts";
import { collectScripts } from "../script-files.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";

/** The fetched system attributes of an environment folder, or null when they are not fetched. */
export async function loadSystemAttributes(envRoot: string): Promise<SystemAttribute[] | null> {
  return parseSystemAttributesJson(await readTextFile(join(envRoot, "metadata", SYSTEM_ATTRIBUTES_JSON)));
}

/** The system attributes are mandatory: without them the later steps would sort attributes into the wrong lists. Offers to fetch them, and returns null when they are still missing. */
export async function requireSystemAttributes(envRoot: string, label: string, selected: unknown): Promise<SystemAttribute[] | null> {
  const existing = await loadSystemAttributes(envRoot);
  if (existing !== null) return existing;
  const action = "Fetch system attributes";
  const choice = await vscode.window.showWarningMessage(`Fetch the system attributes of ${label} first (${setupStepTitle("fetchSystemAttributes")}).`, action);
  if (choice !== action || (await vscode.commands.executeCommand<boolean>("argano.bml.fetchSystemAttributes", selected)) !== true) return null;
  return loadSystemAttributes(envRoot);
}

/** Every readable attributes.json of the selected processes. */
async function loadAttributeFiles(envRoot: string, selected: SelectedProcesses): Promise<ProcessAttributesFile[]> {
  const metadataDir = join(envRoot, "metadata");
  if (!existsSync(metadataDir)) return [];
  const folders = readdirSync(metadataDir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isProcessSelected(entry.name, selected));
  const texts = await Promise.all(folders.map((folder) => readTextFile(join(metadataDir, folder.name, "attributes.json"))));
  return texts.flatMap((text) => (text === null ? [] : (parseProcessAttributesJson(text) ?? [])));
}

/** Writes system-attributes.md with usage counts, keeping the User Description column. */
export async function writeSystemAttributesMarkdown(envRoot: string, attributes: readonly SystemAttribute[], scripts: readonly ScriptInput[], selected: SelectedProcesses): Promise<void> {
  const path = join(envRoot, "metadata", SYSTEM_ATTRIBUTES_MD);
  const rows = analyzeSystemAttributes(scripts, attributes, await readTextFile(path), await loadAttributeFiles(envRoot, selected));
  await writeTextFile(path, renderSystemAttributesMarkdown(rows));
}

export async function fetchSystemAttributesCommand(service: EnvironmentService, output: vscode.OutputChannel, preselected?: unknown): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; attribute metadata is saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  try {
    const count = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching system attributes from ${label}...`, cancellable: true },
      async (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        const attributes = parseSystemAttributes(await fetchSystemAttributes(selected.environment, password, controller.signal));
        if (attributes.length === 0) throw new Error("The CPQ server returned no system attributes. The saved files were not changed.");
        await writeTextFile(join(envRoot, "metadata", SYSTEM_ATTRIBUTES_JSON), serializeSystemAttributes(attributes));
        const processes = selectedProcessesOf(selected.environment);
        await writeSystemAttributesMarkdown(envRoot, attributes, collectScripts(envRoot, processes), processes);
        return attributes.length;
      },
    );
    log(output, `Fetched ${count} system attributes from ${label}`);
    void vscode.window.showInformationMessage(`Saved ${count} system attributes for ${label}.`);
    return true;
  } catch (error) {
    log(output, `Fetch system attributes from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
