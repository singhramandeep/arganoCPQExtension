// "BML: Fetch System Attributes" - saves the environment's system attributes as metadata/system-attributes.json and .md.

import { join } from "node:path";
import * as vscode from "vscode";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import { countAttributeUses } from "../../shared/analyze-code.ts";
import type { ScriptInput } from "../../shared/analyze-code.ts";
import { countUses } from "../../shared/attribute-notes.ts";
import { environmentFolderName } from "../../shared/environments.ts";
import { parseSystemAttributes, serializeSystemAttributes, SYSTEM_ATTRIBUTES_JSON } from "../../shared/system-attributes.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import type { SystemAttribute } from "../../shared/system-attributes.ts";
import { fetchSystemAttributes } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { loadSystemAttributes, updateAttributeNotes } from "../attribute-notes-store.ts";
import { log, writeTextFile } from "../files.ts";
import { withElapsed } from "../progress.ts";
import type { StepOptions } from "../step-lock.ts";
import { withTook } from "../../shared/elapsed.ts";
import { collectScripts } from "../script-files.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";

/** The system attributes are mandatory: without them the later steps would sort attributes into the wrong lists. Offers to fetch them, and returns null when they are still missing. */
export async function requireSystemAttributes(envRoot: string, label: string, selected: unknown): Promise<SystemAttribute[] | null> {
  const existing = await loadSystemAttributes(envRoot);
  if (existing !== null) return existing;
  const action = "Fetch system attributes";
  const choice = await vscode.window.showWarningMessage(`Fetch the system attributes of ${label} first (${setupStepTitle("fetchSystemAttributes")}).`, action);
  if (choice !== action || (await vscode.commands.executeCommand<boolean>("argano.bml.fetchSystemAttributes", selected, { isPart: true })) !== true) return null;
  return loadSystemAttributes(envRoot);
}

/** Saves the use counts of the system attributes and writes system-attributes.md. */
export async function countSystemAttributeUses(envRoot: string, scripts: readonly ScriptInput[], selected: SelectedProcesses): Promise<void> {
  await updateAttributeNotes({ envRoot, process: null, selected }, ({ lists, notes }) => countUses(notes, "system", countAttributeUses(scripts, lists[0])));
}

export async function fetchSystemAttributesCommand(service: EnvironmentService, output: vscode.OutputChannel, preselected?: unknown, options?: StepOptions): Promise<boolean> {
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
  const startedAt = Date.now();
  try {
    const count = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Fetching system attributes from ${label}...`, cancellable: true },
      async (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => {
          controller.abort();
          options?.onCancel?.();
        });
        const attributes = parseSystemAttributes(await fetchSystemAttributes(selected.environment, password, controller.signal));
        if (attributes.length === 0) throw new Error("The CPQ server returned no system attributes. The saved files were not changed.");
        await writeTextFile(join(envRoot, "metadata", SYSTEM_ATTRIBUTES_JSON), serializeSystemAttributes(attributes));
        const processes = selectedProcessesOf(selected.environment);
        await countSystemAttributeUses(envRoot, collectScripts(envRoot, processes), processes);
        return attributes.length;
      },
    );
    log(output, `Fetched ${count} system attributes from ${label}`);
    void vscode.window.showInformationMessage(withTook(`Saved ${count} system attributes for ${label}.`, startedAt));
    return true;
  } catch (error) {
    log(output, `Fetch system attributes from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
